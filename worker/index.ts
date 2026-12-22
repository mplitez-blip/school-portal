import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createMiddleware } from 'hono/factory';
import {
  ChangePasswordInputSchema,
  CreateCategoryInputSchema,
  CreateCoordinatorInputSchema,
  CreateLinkResourceInputSchema,
  CreateSubcategoryInputSchema,
  EcrSubmitInputSchema,
  LoginInputSchema,
  ReorderCategoriesInputSchema,
  ReorderSubcategoriesInputSchema,
  ResetCoordinatorPasswordInputSchema,
  UpdateCategoryInputSchema,
  UpdateEcrConfigInputSchema,
  UpdateResourceInputSchema,
  UpdateSettingsInputSchema,
  UpdateSubcategoryInputSchema,
  UpsertEcrSubjectNoteInputSchema,
} from '../src/shared';
import {
  createAdminToken,
  createCoordinatorToken,
  hashPassword,
  verifyAdminToken,
  verifyCoordinatorToken,
  verifyPassword,
} from './auth';
import {
  allocateUniqueSlug,
  allocateUniqueTableSlug,
  ensureDefaultAdmin,
  getPortalPayload,
  mapResourceRow,
  mapSettingsRow,
  type ResourceRow,
  type SettingsRow,
  type UserRow,
} from './db';
import { fetchLinkPreviewMetadata } from './link-preview';
import type { CoordinatorJwtPayload, Env, JwtUserPayload } from './types';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_LOGO_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_LOGO_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

type AppVariables = {
  admin: JwtUserPayload;
  coordinator: CoordinatorJwtPayload;
};

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use(
  '/api/*',
  cors({
    origin: (origin, c) => {
      const configured = (c.env.CORS_ORIGIN || '*').trim();
      if (configured === '*') return origin || '*';
      const allowed = configured.split(',').map((s: string) => s.trim());
      return origin && allowed.includes(origin) ? origin : allowed[0];
    },
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-ECR-Key'],
  })
);

function constantTimeEquals(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

interface EcrConfigRow {
  submission_key: string;
  submissions_open: number;
  updated_at: string;
}

const DEFAULT_ECR_SUBMISSION_KEY = 'bnahs-ecr-2026-uh43';

async function getOrInitEcrConfig(db: D1Database): Promise<EcrConfigRow> {
  const row = await db
    .prepare('SELECT submission_key, submissions_open, updated_at FROM ecr_config WHERE id = 1')
    .first<EcrConfigRow>();
  if (row) return row;

  const now = new Date().toISOString();
  await db
    .prepare(
      'INSERT OR IGNORE INTO ecr_config (id, submission_key, submissions_open, updated_at) VALUES (1, ?, 1, ?)'
    )
    .bind(DEFAULT_ECR_SUBMISSION_KEY, now)
    .run();
  return {
    submission_key: DEFAULT_ECR_SUBMISSION_KEY,
    submissions_open: 1,
    updated_at: now,
  };
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[/\\?%*:|"<>]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 120) || 'download';
}

async function resolveSubcategoryId(
  db: D1Database,
  categoryId: string,
  rawSubcategoryId: string | null | undefined
): Promise<{ ok: true; value: string | null } | { ok: false; error: string }> {
  const trimmed = (rawSubcategoryId || '').trim();
  if (!trimmed) return { ok: true, value: null };
  const sub = await db
    .prepare('SELECT id FROM subcategories WHERE id = ? AND category_id = ?')
    .bind(trimmed, categoryId)
    .first<{ id: string }>();
  if (!sub) {
    return { ok: false, error: 'Selected subcategory does not belong to the chosen category.' };
  }
  return { ok: true, value: sub.id };
}

// Health check
app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'school-portal-api' });
});

// Public endpoint for Teacher Portal & future Android app (no login required)
app.get('/api/portal', async (c) => {
  const payload = await getPortalPayload(c.env.DB);
  return c.json(payload);
});

async function fetchSchoolLogoResponse(
  env: Env,
  cacheControl: string
): Promise<Response | null> {
  const row = await env.DB.prepare('SELECT logo_key, logo_mime_type FROM settings WHERE id = 1').first<
    Pick<SettingsRow, 'logo_key' | 'logo_mime_type'>
  >();

  if (!row || !row.logo_key) {
    return null;
  }

  const object = await env.FILES.get(row.logo_key);
  if (!object) {
    return null;
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set(
    'Content-Type',
    row.logo_mime_type && row.logo_mime_type in ALLOWED_LOGO_TYPES
      ? row.logo_mime_type
      : 'image/png'
  );
  headers.set('Cache-Control', cacheControl);

  return new Response(object.body, { status: 200, headers });
}

// Public school logo streamed directly from Cloudflare R2
app.get('/api/logo', async (c) => {
  const cacheControl = c.req.query('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
  const response = await fetchSchoolLogoResponse(c.env, cacheControl);
  if (!response) {
    return c.json({ error: 'Logo not found.' }, 404);
  }
  return response;
});

// Serve favicon dynamically derived from the uploaded school logo (falls back to static /favicon.svg)
const serveFavicon = async (c: {
  env: Env;
  req: { url: string; method: string; query: (name: string) => string | undefined };
}): Promise<Response> => {
  const cacheControl = c.req.query('v')
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=300, must-revalidate';
  const response = await fetchSchoolLogoResponse(c.env, cacheControl);
  if (response) {
    return response;
  }

  const fallbackUrl = new URL('/favicon.svg', c.req.url);
  return c.env.ASSETS.fetch(new Request(fallbackUrl.toString(), { method: c.req.method }));
};

app.get('/favicon', serveFavicon);
app.get('/favicon.ico', serveFavicon);

const LINK_PREVIEW_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Public link preview metadata (cached in D1 so repeat visitors trigger zero external fetches)
app.get('/api/link-preview/:id', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    `SELECT id, type, url, preview_title, preview_description, preview_image, preview_site_name, preview_favicon, preview_fetched_at
     FROM resources WHERE id = ? AND type = 'link'`
  )
    .bind(id)
    .first<
      Pick<
        ResourceRow,
        | 'id'
        | 'type'
        | 'url'
        | 'preview_title'
        | 'preview_description'
        | 'preview_image'
        | 'preview_site_name'
        | 'preview_favicon'
        | 'preview_fetched_at'
      >
    >();

  if (!row || !row.url) {
    return c.json({ error: 'Link resource not found.' }, 404);
  }

  const fetchedMs = row.preview_fetched_at ? Date.parse(row.preview_fetched_at) : Number.NaN;
  const isFresh = Number.isFinite(fetchedMs) && Date.now() - fetchedMs < LINK_PREVIEW_TTL_MS;
  if (isFresh) {
    return c.json({
      preview: {
        title: row.preview_title ?? null,
        description: row.preview_description ?? null,
        image: row.preview_image ?? null,
        siteName: row.preview_site_name ?? null,
        favicon: row.preview_favicon ?? null,
        fetchedAt: row.preview_fetched_at ?? null,
      },
    });
  }

  const preview = await fetchLinkPreviewMetadata(row.url);
  await c.env.DB.prepare(
    `UPDATE resources
     SET preview_title = ?, preview_description = ?, preview_image = ?, preview_site_name = ?, preview_favicon = ?, preview_fetched_at = ?
     WHERE id = ?`
  )
    .bind(
      preview.title,
      preview.description,
      preview.image,
      preview.siteName,
      preview.favicon,
      preview.fetchedAt,
      id
    )
    .run();

  return c.json({ preview });
});

// Public resource screenshot thumbnail streamed directly from Cloudflare R2
app.get('/api/thumbnails/:id', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT thumbnail_key, thumbnail_mime_type FROM resources WHERE id = ?')
    .bind(id)
    .first<Pick<ResourceRow, 'thumbnail_key' | 'thumbnail_mime_type'>>();

  if (!row || !row.thumbnail_key) {
    return c.json({ error: 'Thumbnail not found.' }, 404);
  }

  const object = await c.env.FILES.get(row.thumbnail_key);
  if (!object) {
    return c.json({ error: 'Thumbnail file is missing from storage.' }, 404);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set(
    'Content-Type',
    row.thumbnail_mime_type && row.thumbnail_mime_type in ALLOWED_LOGO_TYPES
      ? row.thumbnail_mime_type
      : 'image/png'
  );
  headers.set(
    'Cache-Control',
    c.req.query('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
  );

  return new Response(object.body, { status: 200, headers });
});

async function serveFileDownload(
  env: Env,
  idOrSlug: string,
  shouldTrackAccess: boolean,
  executionCtx?: { waitUntil(promise: Promise<unknown>): void }
): Promise<Response> {
  const key = idOrSlug.trim();
  const row = await env.DB.prepare(
    'SELECT id, file_key, file_name, mime_type FROM resources WHERE type = ? AND (slug = ? OR id = ?) LIMIT 1'
  )
    .bind('file', key, key)
    .first<Pick<ResourceRow, 'id' | 'file_key' | 'file_name' | 'mime_type'>>();

  if (!row || !row.file_key) {
    return new Response(JSON.stringify({ error: 'File not found.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const object = await env.FILES.get(row.file_key);
  if (!object) {
    return new Response(JSON.stringify({ error: 'File is missing from storage.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (shouldTrackAccess) {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const bumpPromise = env.DB.batch([
      env.DB.prepare(
        'UPDATE resources SET access_count = COALESCE(access_count, 0) + 1, last_accessed_at = ? WHERE id = ?'
      ).bind(now, row.id),
      env.DB.prepare(
        `INSERT INTO resource_access_daily (resource_id, access_date, resource_type, access_count)
         VALUES (?, ?, 'file', 1)
         ON CONFLICT(resource_id, access_date) DO UPDATE SET access_count = access_count + 1`
      ).bind(row.id, today),
    ]).catch(() => undefined);
    if (executionCtx) {
      executionCtx.waitUntil(bumpPromise);
    } else {
      await bumpPromise;
    }
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('X-Content-Type-Options', 'nosniff');
  if (row.mime_type) {
    headers.set('Content-Type', row.mime_type);
  } else if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/octet-stream');
  }

  const safeName = sanitizeFileName(row.file_name || 'download');
  const encodedName = encodeURIComponent(safeName);
  headers.set(
    'Content-Disposition',
    `attachment; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodedName}`
  );

  return new Response(object.body, { status: 200, headers });
}

// Public endpoint to record an external link open (used by Teacher Portal for Most Accessed ranking)
app.post('/api/resources/:id/access', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, type FROM resources WHERE id = ? LIMIT 1')
    .bind(id)
    .first<Pick<ResourceRow, 'id' | 'type'>>();

  if (!existing) {
    return c.json({ error: 'Resource not found.' }, 404);
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE resources SET access_count = COALESCE(access_count, 0) + 1, last_accessed_at = ? WHERE id = ?'
    ).bind(now, id),
    c.env.DB.prepare(
      `INSERT INTO resource_access_daily (resource_id, access_date, resource_type, access_count)
       VALUES (?, ?, ?, 1)
       ON CONFLICT(resource_id, access_date) DO UPDATE SET access_count = access_count + 1`
    ).bind(id, today, existing.type),
  ]);

  return c.json({ ok: true });
});

// Public file download streamed directly from Cloudflare R2 (supports ID or vanity slug)
app.get('/api/files/:id', async (c) => {
  return serveFileDownload(c.env, c.req.param('id'), c.req.method === 'GET', c.executionCtx);
});

// Clean vanity download route using the file's title slug (e.g. /download/school-form-1)
app.get('/download/:slug', async (c) => {
  return serveFileDownload(c.env, c.req.param('slug'), c.req.method === 'GET', c.executionCtx);
});

// Public ECR submission endpoint (authenticated via editable Submission Key)
app.post('/api/ecr/submit', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return c.json({ error: 'Invalid JSON submission payload.' }, 400);
  }

  const cfg = await getOrInitEcrConfig(c.env.DB);
  if (Number(cfg.submissions_open) !== 1) {
    return c.json(
      { error: 'ECR submissions are currently closed by the administrator.' },
      403
    );
  }

  const headerKey = (c.req.header('X-ECR-Key') || '').trim();
  const bodyKey =
    typeof (body as Record<string, unknown>).submission_key === 'string'
      ? String((body as Record<string, unknown>).submission_key).trim()
      : '';
  const suppliedKey = headerKey || bodyKey;

  if (!suppliedKey || !constantTimeEquals(suppliedKey, cfg.submission_key)) {
    return c.json(
      {
        error:
          'Invalid or expired submission key. Please enter the updated key or download the latest E-Class Record.',
      },
      401
    );
  }

  const parsed = EcrSubmitInputSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return c.json(
      { error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid ECR submission data.' },
      400
    );
  }

  const d = parsed.data;
  const now = new Date().toISOString();

  const existing = await c.env.DB.prepare(
    'SELECT id FROM ecr_submissions WHERE school_year = ? AND term = ? AND grade_section = ? AND subject = ?'
  )
    .bind(d.school_year, d.term, d.grade_section, d.subject)
    .first<{ id: string }>();

  const recordId = existing?.id || `ecr-${crypto.randomUUID()}`;
  const action = existing ? 'updated' : 'created';

  await c.env.DB.prepare(
    `INSERT INTO ecr_submissions (
      id, school_id, school_year, term, grade_section, track, subject_type, subject,
      teacher, dept_head, ecr_version, exam_hps,
      exam_adv_m, exam_adv_f, exam_adv_tot,
      exam_bench_m, exam_bench_f, exam_bench_tot,
      exam_conn_m, exam_conn_f, exam_conn_tot,
      exam_dev_m, exam_dev_f, exam_dev_tot,
      exam_emg_m, exam_emg_f, exam_emg_tot,
      exam_tot_m, exam_tot_f, exam_tot_all,
      exam_mean, exam_mps, exam_stdev,
      grade_adv_m, grade_adv_f, grade_adv_tot,
      grade_bench_m, grade_bench_f, grade_bench_tot,
      grade_conn_m, grade_conn_f, grade_conn_tot,
      grade_dev_m, grade_dev_f, grade_dev_tot,
      grade_emg_m, grade_emg_f, grade_emg_tot,
      grade_tot_m, grade_tot_f, grade_tot_all,
      passed_total, failed_total, submitted_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?
    )
    ON CONFLICT(school_year, term, grade_section, subject) DO UPDATE SET
      school_id = excluded.school_id,
      track = excluded.track,
      subject_type = excluded.subject_type,
      teacher = excluded.teacher,
      dept_head = excluded.dept_head,
      ecr_version = excluded.ecr_version,
      exam_hps = excluded.exam_hps,
      exam_adv_m = excluded.exam_adv_m,
      exam_adv_f = excluded.exam_adv_f,
      exam_adv_tot = excluded.exam_adv_tot,
      exam_bench_m = excluded.exam_bench_m,
      exam_bench_f = excluded.exam_bench_f,
      exam_bench_tot = excluded.exam_bench_tot,
      exam_conn_m = excluded.exam_conn_m,
      exam_conn_f = excluded.exam_conn_f,
      exam_conn_tot = excluded.exam_conn_tot,
      exam_dev_m = excluded.exam_dev_m,
      exam_dev_f = excluded.exam_dev_f,
      exam_dev_tot = excluded.exam_dev_tot,
      exam_emg_m = excluded.exam_emg_m,
      exam_emg_f = excluded.exam_emg_f,
      exam_emg_tot = excluded.exam_emg_tot,
      exam_tot_m = excluded.exam_tot_m,
      exam_tot_f = excluded.exam_tot_f,
      exam_tot_all = excluded.exam_tot_all,
      exam_mean = excluded.exam_mean,
      exam_mps = excluded.exam_mps,
      exam_stdev = excluded.exam_stdev,
      grade_adv_m = excluded.grade_adv_m,
      grade_adv_f = excluded.grade_adv_f,
      grade_adv_tot = excluded.grade_adv_tot,
      grade_bench_m = excluded.grade_bench_m,
      grade_bench_f = excluded.grade_bench_f,
      grade_bench_tot = excluded.grade_bench_tot,
      grade_conn_m = excluded.grade_conn_m,
      grade_conn_f = excluded.grade_conn_f,
      grade_conn_tot = excluded.grade_conn_tot,
      grade_dev_m = excluded.grade_dev_m,
      grade_dev_f = excluded.grade_dev_f,
      grade_dev_tot = excluded.grade_dev_tot,
      grade_emg_m = excluded.grade_emg_m,
      grade_emg_f = excluded.grade_emg_f,
      grade_emg_tot = excluded.grade_emg_tot,
      grade_tot_m = excluded.grade_tot_m,
      grade_tot_f = excluded.grade_tot_f,
      grade_tot_all = excluded.grade_tot_all,
      passed_total = excluded.passed_total,
      failed_total = excluded.failed_total,
      updated_at = excluded.updated_at`
  )
    .bind(
      recordId,
      d.school_id,
      d.school_year,
      d.term,
      d.grade_section,
      d.track,
      d.subject_type,
      d.subject,
      d.teacher,
      d.dept_head,
      d.ecr_version,
      d.exam_hps,
      d.exam_adv_m,
      d.exam_adv_f,
      d.exam_adv_tot,
      d.exam_bench_m,
      d.exam_bench_f,
      d.exam_bench_tot,
      d.exam_conn_m,
      d.exam_conn_f,
      d.exam_conn_tot,
      d.exam_dev_m,
      d.exam_dev_f,
      d.exam_dev_tot,
      d.exam_emg_m,
      d.exam_emg_f,
      d.exam_emg_tot,
      d.exam_tot_m,
      d.exam_tot_f,
      d.exam_tot_all,
      d.exam_mean,
      d.exam_mps,
      d.exam_stdev,
      d.grade_adv_m,
      d.grade_adv_f,
      d.grade_adv_tot,
      d.grade_bench_m,
      d.grade_bench_f,
      d.grade_bench_tot,
      d.grade_conn_m,
      d.grade_conn_f,
      d.grade_conn_tot,
      d.grade_dev_m,
      d.grade_dev_f,
      d.grade_dev_tot,
      d.grade_emg_m,
      d.grade_emg_f,
      d.grade_emg_tot,
      d.grade_tot_m,
      d.grade_tot_f,
      d.grade_tot_all,
      d.passed_total,
      d.failed_total,
      now,
      now
    )
    .run();

  return c.json({
    ok: true,
    action,
    id: recordId,
    submittedAt: now,
    message:
      action === 'updated'
        ? `Updated ${d.grade_section} - ${d.subject} (${d.term}).`
        : `Submitted ${d.grade_section} - ${d.subject} (${d.term}).`,
  });
});

// Admin authentication
app.post('/api/auth/login', async (c) => {
  await ensureDefaultAdmin(c.env);

  const body = await c.req.json().catch(() => null);
  const parsed = LoginInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid login input.' }, 400);
  }

  const username = parsed.data.username.toLowerCase();
  const user = await c.env.DB.prepare(
    "SELECT id, username, password_hash, role FROM users WHERE LOWER(username) = ? AND role = 'admin'"
  )
    .bind(username)
    .first<UserRow>();

  if (!user || user.role !== 'admin') {
    return c.json({ error: 'Incorrect username or password.' }, 401);
  }

  const valid = await verifyPassword(parsed.data.password, user.password_hash);
  if (!valid) {
    return c.json({ error: 'Incorrect username or password.' }, 401);
  }

  const token = await createAdminToken(c.env, {
    id: user.id,
    username: user.username,
    role: 'admin',
  });

  return c.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
    },
  });
});

// Coordinator authentication (allows provisioned coordinators & admins)
app.post('/api/coordinator/login', async (c) => {
  await ensureDefaultAdmin(c.env);

  const body = await c.req.json().catch(() => null);
  const parsed = LoginInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid login input.' }, 400);
  }

  const username = parsed.data.username.toLowerCase();
  const user = await c.env.DB.prepare(
    "SELECT id, username, display_name, password_hash, role FROM users WHERE LOWER(username) = ? AND role IN ('coordinator', 'admin')"
  )
    .bind(username)
    .first<UserRow>();

  if (!user) {
    return c.json({ error: 'Incorrect username or password.' }, 401);
  }

  const valid = await verifyPassword(parsed.data.password, user.password_hash);
  if (!valid) {
    return c.json({ error: 'Incorrect username or password.' }, 401);
  }

  const displayName = (user.display_name || '').trim() || user.username;
  const token = await createCoordinatorToken(c.env, {
    id: user.id,
    username: user.username,
    displayName,
    role: user.role,
  });

  return c.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      displayName,
      role: user.role,
    },
  });
});

const requireCoordinator = createMiddleware<{ Bindings: Env; Variables: AppVariables }>(
  async (c, next) => {
    const authHeader = c.req.header('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return c.json({ error: 'Coordinator sign-in required.' }, 401);
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = await verifyCoordinatorToken(c.env, token);
    if (!payload) {
      return c.json({ error: 'Session expired. Please sign in again.' }, 401);
    }
    c.set('coordinator', payload);
    await next();
  }
);

app.use('/api/coordinator/me', requireCoordinator);
app.use('/api/coordinator/submissions', requireCoordinator);
app.use('/api/coordinator/notes', requireCoordinator);

app.get('/api/coordinator/me', (c) => {
  const coord = c.get('coordinator');
  return c.json({
    user: {
      id: coord.sub,
      username: coord.username,
      displayName: coord.displayName,
      role: coord.role,
    },
  });
});

app.get('/api/coordinator/submissions', async (c) => {
  const res = await c.env.DB.prepare(
    'SELECT * FROM ecr_submissions ORDER BY school_year DESC, term ASC, grade_section ASC, subject ASC'
  ).all();
  return c.json({
    submissions: res.results ?? [],
  });
});

app.get('/api/coordinator/notes', async (c) => {
  const res = await c.env.DB.prepare(
    'SELECT school_year, term, subject, notes, updated_by, updated_at FROM ecr_subject_notes ORDER BY school_year DESC, term ASC, subject ASC'
  ).all();
  return c.json({
    notes: res.results ?? [],
  });
});

app.put('/api/coordinator/notes', async (c) => {
  const coord = c.get('coordinator');
  const body = await c.req.json().catch(() => null);
  const parsed = UpsertEcrSubjectNoteInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid note payload.' }, 400);
  }

  const { school_year, term, subject } = parsed.data;
  const cleanedNotes = parsed.data.notes.replace(/\r\n/g, '\n').trim();
  const now = new Date().toISOString();
  const updatedBy = coord.displayName || coord.username;

  if (!cleanedNotes) {
    await c.env.DB.prepare(
      'DELETE FROM ecr_subject_notes WHERE school_year = ? AND term = ? AND subject = ?'
    )
      .bind(school_year, term, subject)
      .run();
    return c.json({
      ok: true,
      note: {
        school_year,
        term,
        subject,
        notes: '',
        updated_by: updatedBy,
        updated_at: now,
      },
    });
  }

  await c.env.DB.prepare(
    `INSERT INTO ecr_subject_notes (school_year, term, subject, notes, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_year, term, subject) DO UPDATE SET
       notes = excluded.notes,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`
  )
    .bind(school_year, term, subject, cleanedNotes, updatedBy, now)
    .run();

  return c.json({
    ok: true,
    note: {
      school_year,
      term,
      subject,
      notes: cleanedNotes,
      updated_by: updatedBy,
      updated_at: now,
    },
  });
});

// Protect all /api/admin/* and /api/auth/me + /api/auth/change-password routes
const requireAdmin = createMiddleware<{ Bindings: Env; Variables: AppVariables }>(
  async (c, next) => {
    const authHeader = c.req.header('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return c.json({ error: 'Admin sign-in required.' }, 401);
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = await verifyAdminToken(c.env, token);
    if (!payload) {
      return c.json({ error: 'Session expired. Please sign in again.' }, 401);
    }
    c.set('admin', payload);
    await next();
  }
);

app.use('/api/admin/*', requireAdmin);
app.use('/api/auth/me', requireAdmin);
app.use('/api/auth/change-password', requireAdmin);

app.get('/api/auth/me', (c) => {
  const admin = c.get('admin');
  return c.json({
    user: {
      id: admin.sub,
      username: admin.username,
      role: admin.role,
    },
  });
});

app.post('/api/auth/change-password', async (c) => {
  const admin = c.get('admin');
  const body = await c.req.json().catch(() => null);
  const parsed = ChangePasswordInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid password input.' }, 400);
  }

  const user = await c.env.DB.prepare('SELECT id, password_hash FROM users WHERE id = ?')
    .bind(admin.sub)
    .first<Pick<UserRow, 'id' | 'password_hash'>>();

  if (!user) {
    return c.json({ error: 'Account not found.' }, 404);
  }

  const matches = await verifyPassword(parsed.data.currentPassword, user.password_hash);
  if (!matches) {
    return c.json({ error: 'Current password is incorrect.' }, 400);
  }

  const nextHash = await hashPassword(parsed.data.newPassword);
  await c.env.DB.prepare(
    `UPDATE users SET password_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
  )
    .bind(nextHash, admin.sub)
    .run();

  return c.json({ ok: true });
});

// Admin: Analytics summary & daily access trend
app.get('/api/admin/analytics', async (c) => {
  const rawDays = Number.parseInt(c.req.query('days') || '30', 10);
  const days = Number.isFinite(rawDays) ? Math.min(Math.max(rawDays, 7), 90) : 30;

  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startUtc = new Date(todayUtc);
  startUtc.setUTCDate(startUtc.getUTCDate() - (days - 1));
  const startDateStr = startUtc.toISOString().slice(0, 10);

  const [summaryRow, dailyRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
        COUNT(*) AS total_resources,
        SUM(CASE WHEN type = 'file' THEN 1 ELSE 0 END) AS file_count,
        SUM(CASE WHEN type = 'link' THEN 1 ELSE 0 END) AS link_count,
        COALESCE(SUM(COALESCE(access_count, 0)), 0) AS total_accesses,
        COALESCE(SUM(CASE WHEN type = 'file' THEN COALESCE(access_count, 0) ELSE 0 END), 0) AS total_downloads,
        COALESCE(SUM(CASE WHEN type = 'link' THEN COALESCE(access_count, 0) ELSE 0 END), 0) AS total_link_visits,
        COALESCE(SUM(CASE WHEN type = 'file' THEN COALESCE(file_size, 0) ELSE 0 END), 0) AS total_storage_bytes,
        SUM(CASE WHEN COALESCE(access_count, 0) = 0 THEN 1 ELSE 0 END) AS zero_access_count
       FROM resources`
    ).first<{
      total_resources: number | null;
      file_count: number | null;
      link_count: number | null;
      total_accesses: number | null;
      total_downloads: number | null;
      total_link_visits: number | null;
      total_storage_bytes: number | null;
      zero_access_count: number | null;
    }>(),
    c.env.DB.prepare(
      `SELECT
        access_date,
        COALESCE(SUM(CASE WHEN resource_type = 'file' THEN access_count ELSE 0 END), 0) AS downloads,
        COALESCE(SUM(CASE WHEN resource_type = 'link' THEN access_count ELSE 0 END), 0) AS link_visits
       FROM resource_access_daily
       WHERE access_date >= ?
       GROUP BY access_date
       ORDER BY access_date ASC`
    )
      .bind(startDateStr)
      .all<{ access_date: string; downloads: number | null; link_visits: number | null }>(),
  ]);

  const byDate = new Map<string, { downloads: number; linkVisits: number }>();
  for (const row of dailyRes.results ?? []) {
    byDate.set(row.access_date, {
      downloads: Number(row.downloads ?? 0),
      linkVisits: Number(row.link_visits ?? 0),
    });
  }

  const daily: Array<{ date: string; downloads: number; linkVisits: number; total: number }> = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(startUtc);
    d.setUTCDate(startUtc.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    const counts = byDate.get(key) ?? { downloads: 0, linkVisits: 0 };
    daily.push({
      date: key,
      downloads: counts.downloads,
      linkVisits: counts.linkVisits,
      total: counts.downloads + counts.linkVisits,
    });
  }

  const last7 = daily.slice(-7);
  const last7DaysAccesses = last7.reduce((sum, pt) => sum + pt.total, 0);
  const todayAccesses = daily.length > 0 ? daily[daily.length - 1].total : 0;

  return c.json({
    days,
    generatedAt: now.toISOString(),
    summary: {
      totalAccesses: Number(summaryRow?.total_accesses ?? 0),
      totalDownloads: Number(summaryRow?.total_downloads ?? 0),
      totalLinkVisits: Number(summaryRow?.total_link_visits ?? 0),
      last7DaysAccesses,
      todayAccesses,
      totalResources: Number(summaryRow?.total_resources ?? 0),
      fileCount: Number(summaryRow?.file_count ?? 0),
      linkCount: Number(summaryRow?.link_count ?? 0),
      totalStorageBytes: Number(summaryRow?.total_storage_bytes ?? 0),
      zeroAccessCount: Number(summaryRow?.zero_access_count ?? 0),
    },
    daily,
  });
});

// Admin: Update school name, tagline, announcement
app.patch('/api/admin/settings', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateSettingsInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid school settings.' }, 400);
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO settings (id, school_name, tagline, announcement, updated_at)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       school_name = excluded.school_name,
       tagline = excluded.tagline,
       announcement = excluded.announcement,
       updated_at = excluded.updated_at`
  )
    .bind(parsed.data.schoolName, parsed.data.tagline, parsed.data.announcement, now)
    .run();

  const updated = await c.env.DB.prepare(
    'SELECT school_name, tagline, announcement, logo_key, logo_mime_type, updated_at FROM settings WHERE id = 1'
  ).first<SettingsRow>();

  return c.json({ settings: mapSettingsRow(updated) });
});

// Admin: Upload or replace school logo in R2
app.post('/api/admin/settings/logo', async (c) => {
  const contentType = c.req.header('Content-Type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return c.json({ error: 'Please upload the logo as multipart/form-data.' }, 400);
  }

  const formData = await c.req.formData();
  const rawFile = formData.get('logo') as unknown;
  const file = rawFile instanceof File ? rawFile : null;

  if (!file || file.size === 0) {
    return c.json({ error: 'Please choose an image file to upload.' }, 400);
  }

  if (file.size > MAX_LOGO_BYTES) {
    return c.json({ error: 'Logo image is too large. Maximum size is 5 MB.' }, 400);
  }

  const mimeType = (file.type || '').toLowerCase();
  const ext = ALLOWED_LOGO_TYPES[mimeType];
  if (!ext) {
    return c.json({ error: 'Unsupported image type. Please upload a PNG, JPG, WebP, GIF, or AVIF image.' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT logo_key FROM settings WHERE id = 1').first<
    Pick<SettingsRow, 'logo_key'>
  >();

  const logoKey = `branding/logo-${crypto.randomUUID()}.${ext}`;
  await c.env.FILES.put(logoKey, await file.arrayBuffer(), {
    httpMetadata: { contentType: mimeType },
    customMetadata: { originalName: sanitizeFileName(file.name) },
  });

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO settings (id, school_name, tagline, announcement, logo_key, logo_mime_type, updated_at)
     VALUES (1, 'School Portal', 'Teacher Resource & Submission Hub', '', ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       logo_key = excluded.logo_key,
       logo_mime_type = excluded.logo_mime_type,
       updated_at = excluded.updated_at`
  )
    .bind(logoKey, mimeType, now)
    .run();

  if (existing?.logo_key && existing.logo_key !== logoKey) {
    await c.env.FILES.delete(existing.logo_key).catch(() => undefined);
  }

  const updated = await c.env.DB.prepare(
    'SELECT school_name, tagline, announcement, logo_key, logo_mime_type, updated_at FROM settings WHERE id = 1'
  ).first<SettingsRow>();

  return c.json({ settings: mapSettingsRow(updated) });
});

// Admin: Remove custom school logo (reverts to default emblem)
app.delete('/api/admin/settings/logo', async (c) => {
  const existing = await c.env.DB.prepare('SELECT logo_key FROM settings WHERE id = 1').first<
    Pick<SettingsRow, 'logo_key'>
  >();

  if (existing?.logo_key) {
    await c.env.FILES.delete(existing.logo_key).catch(() => undefined);
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    'UPDATE settings SET logo_key = NULL, logo_mime_type = NULL, updated_at = ? WHERE id = 1'
  )
    .bind(now)
    .run();

  const updated = await c.env.DB.prepare(
    'SELECT school_name, tagline, announcement, logo_key, logo_mime_type, updated_at FROM settings WHERE id = 1'
  ).first<SettingsRow>();

  return c.json({ settings: mapSettingsRow(updated) });
});

// Admin: Create category
app.post('/api/admin/categories', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = CreateCategoryInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid category details.' }, 400);
  }

  const slug = await allocateUniqueTableSlug(c.env.DB, 'categories', parsed.data.name);
  let id = `cat-${slug}`;
  const idCollision = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (idCollision) {
    id = `cat-${slug}-${crypto.randomUUID().slice(0, 6)}`;
  }

  const maxRow = await c.env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM categories').first<{
    max_order: number;
  }>();
  const sortOrder = (maxRow?.max_order ?? 0) + 1;

  await c.env.DB.prepare(
    'INSERT INTO categories (id, slug, name, description, sort_order) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(id, slug, parsed.data.name, parsed.data.description, sortOrder)
    .run();

  return c.json(
    {
      category: {
        id,
        slug,
        name: parsed.data.name,
        description: parsed.data.description,
        sortOrder,
      },
    },
    201
  );
});

// Admin: Reorder categories
app.patch('/api/admin/categories/reorder', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = ReorderCategoriesInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid category order.' }, 400);
  }

  const uniqueIds = new Set(parsed.data.ids);
  if (uniqueIds.size !== parsed.data.ids.length) {
    return c.json({ error: 'Duplicate category IDs are not allowed.' }, 400);
  }

  const existingRes = await c.env.DB.prepare(
    'SELECT id FROM categories ORDER BY sort_order ASC, name ASC'
  ).all<{ id: string }>();
  const existingIds = (existingRes.results ?? []).map((r) => r.id);
  const existingSet = new Set(existingIds);

  for (const id of parsed.data.ids) {
    if (!existingSet.has(id)) {
      return c.json({ error: 'One or more categories no longer exist.' }, 400);
    }
  }

  const orderedIds = [
    ...parsed.data.ids,
    ...existingIds.filter((id) => !uniqueIds.has(id)),
  ];

  await c.env.DB.batch(
    orderedIds.map((id, idx) =>
      c.env.DB.prepare('UPDATE categories SET sort_order = ? WHERE id = ?').bind(idx + 1, id)
    )
  );

  const updatedRes = await c.env.DB.prepare(
    'SELECT id, slug, name, description, sort_order FROM categories ORDER BY sort_order ASC, name ASC'
  ).all<{ id: string; slug: string; name: string; description: string; sort_order: number }>();

  return c.json({
    categories: (updatedRes.results ?? []).map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      sortOrder: row.sort_order,
    })),
  });
});

// Admin: Rename / update category
app.patch('/api/admin/categories/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(
    'SELECT id, slug, name, description, sort_order FROM categories WHERE id = ?'
  )
    .bind(id)
    .first<{ id: string; slug: string; name: string; description: string; sort_order: number }>();

  if (!existing) {
    return c.json({ error: 'Category not found.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = UpdateCategoryInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid category details.' }, 400);
  }

  const nextName = parsed.data.name;
  const nextDescription = parsed.data.description !== undefined ? parsed.data.description : existing.description;
  const nextSlug =
    nextName !== existing.name
      ? await allocateUniqueTableSlug(c.env.DB, 'categories', nextName, id)
      : existing.slug;

  await c.env.DB.prepare('UPDATE categories SET slug = ?, name = ?, description = ? WHERE id = ?')
    .bind(nextSlug, nextName, nextDescription, id)
    .run();

  return c.json({
    category: {
      id: existing.id,
      slug: nextSlug,
      name: nextName,
      description: nextDescription,
      sortOrder: existing.sort_order,
    },
  });
});

// Admin: Delete category (blocked if resources still exist inside it to prevent accidental data loss)
app.delete('/api/admin/categories/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, name FROM categories WHERE id = ?')
    .bind(id)
    .first<{ id: string; name: string }>();

  if (!existing) {
    return c.json({ error: 'Category not found.' }, 404);
  }

  const countRow = await c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM resources WHERE category_id = ?')
    .bind(id)
    .first<{ cnt: number }>();
  const resourceCount = Number(countRow?.cnt ?? 0);

  if (resourceCount > 0) {
    return c.json(
      {
        error: `Cannot delete "${existing.name}" because it still has ${resourceCount} item${resourceCount === 1 ? '' : 's'}. Move or delete those items first.`,
      },
      409
    );
  }

  await c.env.DB.prepare('DELETE FROM subcategories WHERE category_id = ?').bind(id).run();
  await c.env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Admin: Create subcategory under an existing category
app.post('/api/admin/subcategories', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = CreateSubcategoryInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid subcategory details.' }, 400);
  }

  const parent = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?')
    .bind(parsed.data.categoryId)
    .first<{ id: string }>();
  if (!parent) {
    return c.json({ error: 'Selected parent category does not exist.' }, 400);
  }

  const slug = await allocateUniqueTableSlug(c.env.DB, 'subcategories', parsed.data.name);
  let id = `sub-${slug}`;
  const idCollision = await c.env.DB.prepare('SELECT id FROM subcategories WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (idCollision) {
    id = `sub-${slug}-${crypto.randomUUID().slice(0, 6)}`;
  }

  const maxRow = await c.env.DB.prepare(
    'SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM subcategories WHERE category_id = ?'
  )
    .bind(parsed.data.categoryId)
    .first<{ max_order: number }>();
  const sortOrder = (maxRow?.max_order ?? 0) + 1;

  await c.env.DB.prepare(
    'INSERT INTO subcategories (id, category_id, slug, name, description, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(id, parsed.data.categoryId, slug, parsed.data.name, parsed.data.description, sortOrder)
    .run();

  return c.json(
    {
      subcategory: {
        id,
        categoryId: parsed.data.categoryId,
        slug,
        name: parsed.data.name,
        description: parsed.data.description,
        sortOrder,
      },
    },
    201
  );
});

// Admin: Reorder subcategories within a parent category
app.patch('/api/admin/subcategories/reorder', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = ReorderSubcategoriesInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid subcategory order.' }, 400);
  }

  const uniqueIds = new Set(parsed.data.ids);
  if (uniqueIds.size !== parsed.data.ids.length) {
    return c.json({ error: 'Duplicate subcategory IDs are not allowed.' }, 400);
  }

  const parent = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?')
    .bind(parsed.data.categoryId)
    .first<{ id: string }>();
  if (!parent) {
    return c.json({ error: 'Parent category not found.' }, 404);
  }

  const existingRes = await c.env.DB.prepare(
    'SELECT id FROM subcategories WHERE category_id = ? ORDER BY sort_order ASC, name ASC'
  )
    .bind(parsed.data.categoryId)
    .all<{ id: string }>();
  const existingIds = (existingRes.results ?? []).map((r) => r.id);
  const existingSet = new Set(existingIds);

  for (const id of parsed.data.ids) {
    if (!existingSet.has(id)) {
      return c.json({ error: 'One or more subcategories do not belong to the chosen category.' }, 400);
    }
  }

  const orderedIds = [
    ...parsed.data.ids,
    ...existingIds.filter((id) => !uniqueIds.has(id)),
  ];

  await c.env.DB.batch(
    orderedIds.map((id, idx) =>
      c.env.DB.prepare('UPDATE subcategories SET sort_order = ? WHERE id = ? AND category_id = ?').bind(
        idx + 1,
        id,
        parsed.data.categoryId
      )
    )
  );

  const updatedRes = await c.env.DB.prepare(
    'SELECT id, category_id, slug, name, description, sort_order FROM subcategories WHERE category_id = ? ORDER BY sort_order ASC, name ASC'
  )
    .bind(parsed.data.categoryId)
    .all<{
      id: string;
      category_id: string;
      slug: string;
      name: string;
      description: string;
      sort_order: number;
    }>();

  return c.json({
    subcategories: (updatedRes.results ?? []).map((row) => ({
      id: row.id,
      categoryId: row.category_id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      sortOrder: row.sort_order,
    })),
  });
});

// Admin: Rename / update subcategory
app.patch('/api/admin/subcategories/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(
    'SELECT id, category_id, slug, name, description, sort_order FROM subcategories WHERE id = ?'
  )
    .bind(id)
    .first<{
      id: string;
      category_id: string;
      slug: string;
      name: string;
      description: string;
      sort_order: number;
    }>();

  if (!existing) {
    return c.json({ error: 'Subcategory not found.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = UpdateSubcategoryInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid subcategory details.' }, 400);
  }

  const nextName = parsed.data.name;
  const nextDescription = parsed.data.description !== undefined ? parsed.data.description : existing.description;
  const nextSlug =
    nextName !== existing.name
      ? await allocateUniqueTableSlug(c.env.DB, 'subcategories', nextName, id)
      : existing.slug;

  await c.env.DB.prepare('UPDATE subcategories SET slug = ?, name = ?, description = ? WHERE id = ?')
    .bind(nextSlug, nextName, nextDescription, id)
    .run();

  return c.json({
    subcategory: {
      id: existing.id,
      categoryId: existing.category_id,
      slug: nextSlug,
      name: nextName,
      description: nextDescription,
      sortOrder: existing.sort_order,
    },
  });
});

// Admin: Delete subcategory (resources remain safely in their parent category with subcategory cleared)
app.delete('/api/admin/subcategories/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM subcategories WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();

  if (!existing) {
    return c.json({ error: 'Subcategory not found.' }, 404);
  }

  await c.env.DB.prepare('UPDATE resources SET subcategory_id = NULL WHERE subcategory_id = ?')
    .bind(id)
    .run();
  await c.env.DB.prepare('DELETE FROM subcategories WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Admin: Create external link resource (JSON) OR upload file resource to R2 (multipart/form-data)
app.post('/api/admin/resources', async (c) => {
  const contentType = c.req.header('Content-Type') || '';
  const now = new Date().toISOString();
  const id = `res-${crypto.randomUUID()}`;

  if (contentType.includes('multipart/form-data')) {
    const formData = await c.req.formData();
    const categoryId = String(formData.get('categoryId') || '').trim();
    const rawSubcategoryId = String(formData.get('subcategoryId') || '').trim();
    const title = String(formData.get('title') || '').trim();
    const description = String(formData.get('description') || '').trim();
    const isPinned = formData.get('isPinned') === 'true' || formData.get('isPinned') === 'on';
    const rawFile = formData.get('file') as unknown;
    const file = rawFile instanceof File ? rawFile : null;

    if (!categoryId || title.length < 2) {
      return c.json({ error: 'Category and title (at least 2 characters) are required.' }, 400);
    }

    if (!file || file.size === 0) {
      return c.json({ error: 'Please select a file to upload.' }, 400);
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return c.json({ error: 'File is too large. Maximum upload size is 25 MB.' }, 400);
    }

    const cat = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?')
      .bind(categoryId)
      .first<{ id: string }>();
    if (!cat) {
      return c.json({ error: 'Selected category does not exist.' }, 400);
    }

    const subCheck = await resolveSubcategoryId(c.env.DB, categoryId, rawSubcategoryId);
    if (!subCheck.ok) {
      return c.json({ error: subCheck.error }, 400);
    }

    const safeName = sanitizeFileName(file.name);
    const fileKey = `resources/${id}/${crypto.randomUUID()}-${safeName}`;
    const mimeType = file.type || 'application/octet-stream';
    const slug = await allocateUniqueSlug(c.env.DB, title, id);

    await c.env.FILES.put(fileKey, await file.arrayBuffer(), {
      httpMetadata: { contentType: mimeType },
      customMetadata: { originalName: safeName, resourceId: id },
    });

    await c.env.DB.prepare(
      `INSERT INTO resources (
        id, slug, category_id, subcategory_id, title, description, type, url, file_key, file_name, file_size, mime_type, is_pinned, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'file', NULL, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
      .bind(
        id,
        slug,
        categoryId,
        subCheck.value,
        title,
        description,
        fileKey,
        safeName,
        file.size,
        mimeType,
        isPinned ? 1 : 0,
        now,
        now
      )
      .run();

    const created = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?')
      .bind(id)
      .first<ResourceRow>();

    return c.json({ resource: created ? mapResourceRow(created) : null }, 201);
  }

  // JSON link resource
  const body = await c.req.json().catch(() => null);
  const parsed = CreateLinkResourceInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid link details.' }, 400);
  }

  const cat = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?')
    .bind(parsed.data.categoryId)
    .first<{ id: string }>();
  if (!cat) {
    return c.json({ error: 'Selected category does not exist.' }, 400);
  }

  const subCheck = await resolveSubcategoryId(c.env.DB, parsed.data.categoryId, parsed.data.subcategoryId);
  if (!subCheck.ok) {
    return c.json({ error: subCheck.error }, 400);
  }

  const preview = await fetchLinkPreviewMetadata(parsed.data.url);

  await c.env.DB.prepare(
    `INSERT INTO resources (
      id, category_id, subcategory_id, title, description, type, url, file_key, file_name, file_size, mime_type, is_pinned, sort_order, created_at, updated_at,
      preview_title, preview_description, preview_image, preview_site_name, preview_favicon, preview_fetched_at
    ) VALUES (?, ?, ?, ?, ?, 'link', ?, NULL, NULL, NULL, NULL, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      parsed.data.categoryId,
      subCheck.value,
      parsed.data.title,
      parsed.data.description,
      parsed.data.url,
      parsed.data.isPinned ? 1 : 0,
      now,
      now,
      preview.title,
      preview.description,
      preview.image,
      preview.siteName,
      preview.favicon,
      preview.fetchedAt
    )
    .run();

  const created = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?')
    .bind(id)
    .first<ResourceRow>();

  return c.json({ resource: created ? mapResourceRow(created) : null }, 201);
});

// Admin: Edit resource metadata (or pin/unpin)
app.patch('/api/admin/resources/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?')
    .bind(id)
    .first<ResourceRow>();

  if (!existing) {
    return c.json({ error: 'Resource not found.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = UpdateResourceInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' }, 400);
  }

  const nextCategoryId = parsed.data.categoryId ?? existing.category_id;
  if (parsed.data.categoryId) {
    const cat = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?')
      .bind(nextCategoryId)
      .first<{ id: string }>();
    if (!cat) {
      return c.json({ error: 'Selected category does not exist.' }, 400);
    }
  }

  let nextSubcategoryId: string | null;
  if (parsed.data.subcategoryId !== undefined) {
    const subCheck = await resolveSubcategoryId(c.env.DB, nextCategoryId, parsed.data.subcategoryId);
    if (!subCheck.ok) {
      return c.json({ error: subCheck.error }, 400);
    }
    nextSubcategoryId = subCheck.value;
  } else if (nextCategoryId !== existing.category_id) {
    nextSubcategoryId = null;
  } else {
    nextSubcategoryId = existing.subcategory_id ?? null;
  }

  const nextTitle = parsed.data.title ?? existing.title;
  const nextDescription = parsed.data.description ?? existing.description;
  const nextUrl = existing.type === 'link' ? (parsed.data.url ?? existing.url) : null;
  const nextPinned = parsed.data.isPinned !== undefined ? (parsed.data.isPinned ? 1 : 0) : existing.is_pinned;
  const now = new Date().toISOString();
  const nextSlug =
    existing.type === 'file'
      ? nextTitle !== existing.title || !existing.slug
        ? await allocateUniqueSlug(c.env.DB, nextTitle, id)
        : existing.slug
      : existing.slug ?? null;

  const urlChanged = existing.type === 'link' && nextUrl && nextUrl !== existing.url;
  if (urlChanged) {
    const preview = await fetchLinkPreviewMetadata(nextUrl);
    await c.env.DB.prepare(
      `UPDATE resources
       SET slug = ?, category_id = ?, subcategory_id = ?, title = ?, description = ?, url = ?, is_pinned = ?, updated_at = ?,
           preview_title = ?, preview_description = ?, preview_image = ?, preview_site_name = ?, preview_favicon = ?, preview_fetched_at = ?
       WHERE id = ?`
    )
      .bind(
        nextSlug,
        nextCategoryId,
        nextSubcategoryId,
        nextTitle,
        nextDescription,
        nextUrl,
        nextPinned,
        now,
        preview.title,
        preview.description,
        preview.image,
        preview.siteName,
        preview.favicon,
        preview.fetchedAt,
        id
      )
      .run();
  } else {
    await c.env.DB.prepare(
      `UPDATE resources
       SET slug = ?, category_id = ?, subcategory_id = ?, title = ?, description = ?, url = ?, is_pinned = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(nextSlug, nextCategoryId, nextSubcategoryId, nextTitle, nextDescription, nextUrl, nextPinned, now, id)
      .run();
  }

  const updated = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?')
    .bind(id)
    .first<ResourceRow>();

  return c.json({ resource: updated ? mapResourceRow(updated) : null });
});

// Admin: Replace the uploaded R2 file for an existing file resource (preserves vanity slug & metadata)
app.post('/api/admin/resources/:id/file', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, type, title, slug, file_key FROM resources WHERE id = ?')
    .bind(id)
    .first<Pick<ResourceRow, 'id' | 'type' | 'title' | 'slug' | 'file_key'>>();

  if (!existing) {
    return c.json({ error: 'Resource not found.' }, 404);
  }
  if (existing.type !== 'file') {
    return c.json({ error: 'Only uploaded file resources can have their file replaced.' }, 400);
  }

  const contentType = c.req.header('Content-Type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return c.json({ error: 'Please upload the replacement file as multipart/form-data.' }, 400);
  }

  const formData = await c.req.formData();
  const rawFile = formData.get('file') as unknown;
  const file = rawFile instanceof File ? rawFile : null;

  if (!file || file.size === 0) {
    return c.json({ error: 'Please choose a replacement file to upload.' }, 400);
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return c.json({ error: 'File is too large. Maximum upload size is 25 MB.' }, 400);
  }

  const safeName = sanitizeFileName(file.name);
  const newFileKey = `resources/${id}/${crypto.randomUUID()}-${safeName}`;
  const mimeType = file.type || 'application/octet-stream';
  const nextSlug = existing.slug || (await allocateUniqueSlug(c.env.DB, existing.title, id));

  await c.env.FILES.put(newFileKey, await file.arrayBuffer(), {
    httpMetadata: { contentType: mimeType },
    customMetadata: { originalName: safeName, resourceId: id },
  });

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE resources
     SET slug = ?, file_key = ?, file_name = ?, file_size = ?, mime_type = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(nextSlug, newFileKey, safeName, file.size, mimeType, now, id)
    .run();

  if (existing.file_key && existing.file_key !== newFileKey) {
    await c.env.FILES.delete(existing.file_key).catch(() => undefined);
  }

  const updated = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?')
    .bind(id)
    .first<ResourceRow>();

  return c.json({ resource: updated ? mapResourceRow(updated) : null });
});

// Admin: Upload or replace manual screenshot thumbnail (PNG/JPG/WebP) for a resource
app.post('/api/admin/resources/:id/thumbnail', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, thumbnail_key FROM resources WHERE id = ?')
    .bind(id)
    .first<Pick<ResourceRow, 'id' | 'thumbnail_key'>>();

  if (!existing) {
    return c.json({ error: 'Resource not found.' }, 404);
  }

  const contentType = c.req.header('Content-Type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return c.json({ error: 'Please upload the screenshot as multipart/form-data.' }, 400);
  }

  const formData = await c.req.formData();
  const rawFile = formData.get('thumbnail') as unknown;
  const file = rawFile instanceof File ? rawFile : null;

  if (!file || file.size === 0) {
    return c.json({ error: 'Please choose a PNG or JPG screenshot image.' }, 400);
  }

  if (file.size > MAX_LOGO_BYTES) {
    return c.json({ error: 'Screenshot image is too large. Maximum size is 5 MB.' }, 400);
  }

  const mimeType = (file.type || '').toLowerCase();
  const ext = ALLOWED_LOGO_TYPES[mimeType];
  if (!ext) {
    return c.json({ error: 'Unsupported image type. Please upload a PNG, JPG, or WebP screenshot.' }, 400);
  }

  const thumbKey = `thumbnails/${id}-${crypto.randomUUID()}.${ext}`;
  await c.env.FILES.put(thumbKey, await file.arrayBuffer(), {
    httpMetadata: { contentType: mimeType },
    customMetadata: { originalName: sanitizeFileName(file.name), resourceId: id },
  });

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    'UPDATE resources SET thumbnail_key = ?, thumbnail_mime_type = ?, updated_at = ? WHERE id = ?'
  )
    .bind(thumbKey, mimeType, now, id)
    .run();

  if (existing.thumbnail_key && existing.thumbnail_key !== thumbKey) {
    await c.env.FILES.delete(existing.thumbnail_key).catch(() => undefined);
  }

  const updated = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?')
    .bind(id)
    .first<ResourceRow>();

  return c.json({ resource: updated ? mapResourceRow(updated) : null });
});

// Admin: Remove manual screenshot thumbnail for a resource
app.delete('/api/admin/resources/:id/thumbnail', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, thumbnail_key FROM resources WHERE id = ?')
    .bind(id)
    .first<Pick<ResourceRow, 'id' | 'thumbnail_key'>>();

  if (!existing) {
    return c.json({ error: 'Resource not found.' }, 404);
  }

  if (existing.thumbnail_key) {
    await c.env.FILES.delete(existing.thumbnail_key).catch(() => undefined);
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    'UPDATE resources SET thumbnail_key = NULL, thumbnail_mime_type = NULL, updated_at = ? WHERE id = ?'
  )
    .bind(now, id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM resources WHERE id = ?')
    .bind(id)
    .first<ResourceRow>();

  return c.json({ resource: updated ? mapResourceRow(updated) : null });
});

// Admin: Delete resource (and remove object + screenshot from R2 if present)
app.delete('/api/admin/resources/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, type, file_key, thumbnail_key FROM resources WHERE id = ?')
    .bind(id)
    .first<Pick<ResourceRow, 'id' | 'type' | 'file_key' | 'thumbnail_key'>>();

  if (!existing) {
    return c.json({ error: 'Resource not found.' }, 404);
  }

  if (existing.type === 'file' && existing.file_key) {
    await c.env.FILES.delete(existing.file_key).catch(() => undefined);
  }
  if (existing.thumbnail_key) {
    await c.env.FILES.delete(existing.thumbnail_key).catch(() => undefined);
  }

  await c.env.DB.prepare('DELETE FROM resources WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Admin: Get ECR submission settings (key + open/closed status)
app.get('/api/admin/ecr/config', async (c) => {
  const cfg = await getOrInitEcrConfig(c.env.DB);
  return c.json({
    config: {
      submissionKey: cfg.submission_key,
      submissionsOpen: Number(cfg.submissions_open) === 1,
      updatedAt: cfg.updated_at,
    },
  });
});

// Admin: Update ECR submission key and open/closed switch
app.patch('/api/admin/ecr/config', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateEcrConfigInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid ECR settings.' }, 400);
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO ecr_config (id, submission_key, submissions_open, updated_at)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       submission_key = excluded.submission_key,
       submissions_open = excluded.submissions_open,
       updated_at = excluded.updated_at`
  )
    .bind(parsed.data.submissionKey, parsed.data.submissionsOpen ? 1 : 0, now)
    .run();

  return c.json({
    config: {
      submissionKey: parsed.data.submissionKey,
      submissionsOpen: parsed.data.submissionsOpen,
      updatedAt: now,
    },
  });
});

// Admin: List submitted ECR data (supports schoolYear, term, search filters)
app.get('/api/admin/ecr/submissions', async (c) => {
  const schoolYear = (c.req.query('schoolYear') || '').trim();
  const term = (c.req.query('term') || '').trim().toUpperCase();
  const search = (c.req.query('search') || '').trim().toLowerCase();

  const clauses: string[] = [];
  const params: unknown[] = [];

  if (schoolYear) {
    clauses.push('school_year = ?');
    params.push(schoolYear);
  }
  if (term && (term === 'TERM1' || term === 'TERM2' || term === 'TERM3')) {
    clauses.push('term = ?');
    params.push(term);
  }
  if (search) {
    clauses.push(
      '(LOWER(grade_section) LIKE ? OR LOWER(subject) LIKE ? OR LOWER(teacher) LIKE ? OR LOWER(track) LIKE ? OR LOWER(dept_head) LIKE ?)'
    );
    const pat = `%${search}%`;
    params.push(pat, pat, pat, pat, pat);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const stmt = c.env.DB.prepare(
    `SELECT * FROM ecr_submissions ${whereSql} ORDER BY updated_at DESC LIMIT 500`
  );
  const res = params.length > 0 ? await stmt.bind(...params).all() : await stmt.all();

  return c.json({
    submissions: res.results ?? [],
  });
});

// Admin: Delete ALL ECR submission records
app.delete('/api/admin/ecr/submissions', async (c) => {
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM ecr_submissions').first<{ cnt: number }>();
  const deleted = Number(countRow?.cnt || 0);
  await c.env.DB.prepare('DELETE FROM ecr_submissions').run();
  return c.json({ ok: true, deleted });
});

// Admin: Delete an ECR submission record
app.delete('/api/admin/ecr/submissions/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM ecr_submissions WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Submission record not found.' }, 404);
  }
  await c.env.DB.prepare('DELETE FROM ecr_submissions WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Admin: List provisioned Coordinator accounts
app.get('/api/admin/coordinators', async (c) => {
  const res = await c.env.DB.prepare(
    "SELECT id, username, display_name, role, created_at, updated_at FROM users WHERE role = 'coordinator' ORDER BY LOWER(username) ASC"
  ).all<UserRow>();

  return c.json({
    coordinators: (res.results ?? []).map((u) => ({
      id: u.id,
      username: u.username,
      displayName: (u.display_name || '').trim(),
      role: 'coordinator' as const,
      createdAt: u.created_at || '',
      updatedAt: u.updated_at || '',
    })),
  });
});

// Admin: Provision a new Coordinator account
app.post('/api/admin/coordinators', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = CreateCoordinatorInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid coordinator details.' }, 400);
  }

  const usernameLower = parsed.data.username.toLowerCase();
  const clash = await c.env.DB.prepare('SELECT id FROM users WHERE LOWER(username) = ?')
    .bind(usernameLower)
    .first<{ id: string }>();
  if (clash) {
    return c.json({ error: 'That username is already in use.' }, 409);
  }

  const id = `coord-${crypto.randomUUID()}`;
  const passwordHash = await hashPassword(parsed.data.password);
  const now = new Date().toISOString();
  const displayName = parsed.data.displayName.trim();

  await c.env.DB.prepare(
    `INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'coordinator', ?, ?)`
  )
    .bind(id, usernameLower, displayName, passwordHash, now, now)
    .run();

  return c.json(
    {
      coordinator: {
        id,
        username: usernameLower,
        displayName,
        role: 'coordinator' as const,
        createdAt: now,
        updatedAt: now,
      },
    },
    201
  );
});

// Admin: Reset a Coordinator account password
app.patch('/api/admin/coordinators/:id/password', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = ResetCoordinatorPasswordInputSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid password.' }, 400);
  }

  const existing = await c.env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'coordinator'")
    .bind(id)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Coordinator account not found.' }, 404);
  }

  const nextHash = await hashPassword(parsed.data.password);
  const now = new Date().toISOString();
  await c.env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ? AND role = 'coordinator'")
    .bind(nextHash, now, id)
    .run();

  return c.json({ ok: true });
});

// Admin: Delete a Coordinator account
app.delete('/api/admin/coordinators/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'coordinator'")
    .bind(id)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Coordinator account not found.' }, 404);
  }

  await c.env.DB.prepare("DELETE FROM users WHERE id = ? AND role = 'coordinator'").bind(id).run();
  return c.json({ ok: true });
});

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'Endpoint not found.' }, 404);
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

app.onError((err, c) => {
  console.error('API Error:', err);
  return c.json({ error: 'Unexpected server error.' }, 500);
});

export default app;
