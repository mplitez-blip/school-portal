import type {
  AdminAnalytics,
  Category,
  CoordinatorAccount,
  EcrConfig,
  EcrSubmission,
  EcrSubjectNote,
  LinkPreview,
  PortalPayload,
  Resource,
  SchoolSettings,
  Subcategory,
} from '../shared';

export const API_URL = (import.meta.env.PUBLIC_API_URL || '').replace(/\/+$/, '');

const TOKEN_STORAGE_KEY = 'school_portal_admin_token';

export function getSavedToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors
  }
}

export function clearToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getFileDownloadUrl(resourceId: string): string {
  return `${API_URL}/api/files/${encodeURIComponent(resourceId)}`;
}

export function getVanityDownloadUrl(resource: Pick<Resource, 'id' | 'slug'>): string {
  if (!resource.slug) return getFileDownloadUrl(resource.id);
  const encodedSlug = encodeURIComponent(resource.slug);
  if (API_URL) return `${API_URL}/download/${encodedSlug}`;
  if (typeof window !== 'undefined') return `${window.location.origin}/download/${encodedSlug}`;
  return `/download/${encodedSlug}`;
}

export function resolveApiAssetUrl(pathOrUrl: string | null | undefined): string | null {
  if (!pathOrUrl) return null;
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) return pathOrUrl;
  return `${API_URL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // Ignore non-JSON body
  }
  return `Request failed (${res.status}).`;
}

export async function fetchPortal(): Promise<PortalPayload> {
  const res = await fetch(`${API_URL}/api/portal`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as PortalPayload;
}

export async function fetchLinkPreview(resourceId: string): Promise<LinkPreview> {
  const res = await fetch(`${API_URL}/api/link-preview/${encodeURIComponent(resourceId)}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { preview: LinkPreview };
  return data.preview;
}

export function recordResourceAccess(resourceId: string): void {
  try {
    void fetch(`${API_URL}/api/resources/${encodeURIComponent(resourceId)}/access`, {
      method: 'POST',
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Ignore non-critical telemetry failures
  }
}

export async function adminLogin(
  username: string,
  password: string
): Promise<{ token: string; user: { id: string; username: string; role: string } }> {
  const res = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { token: string; user: { id: string; username: string; role: string } };
}

export async function verifyAdminSession(
  token: string
): Promise<{ user: { id: string; username: string; role: string } } | null> {
  const res = await fetch(`${API_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as { user: { id: string; username: string; role: string } };
}

export async function updateSchoolSettings(
  token: string,
  input: { schoolName: string; tagline: string; announcement: string }
): Promise<{ settings: SchoolSettings }> {
  const res = await fetch(`${API_URL}/api/admin/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { settings: SchoolSettings };
}

export async function uploadSchoolLogo(
  token: string,
  file: File
): Promise<{ settings: SchoolSettings }> {
  const formData = new FormData();
  formData.append('logo', file);
  const res = await fetch(`${API_URL}/api/admin/settings/logo`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { settings: SchoolSettings };
}

export async function deleteSchoolLogo(token: string): Promise<{ settings: SchoolSettings }> {
  const res = await fetch(`${API_URL}/api/admin/settings/logo`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { settings: SchoolSettings };
}

export async function changeAdminPassword(
  token: string,
  input: { currentPassword: string; newPassword: string }
): Promise<void> {
  const res = await fetch(`${API_URL}/api/auth/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function createLinkResource(
  token: string,
  input: {
    categoryId: string;
    subcategoryId?: string | null;
    title: string;
    description: string;
    url: string;
    isPinned: boolean;
  }
): Promise<{ resource: Resource }> {
  const res = await fetch(`${API_URL}/api/admin/resources`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { resource: Resource };
}

export async function createFileResource(
  token: string,
  formData: FormData
): Promise<{ resource: Resource }> {
  const res = await fetch(`${API_URL}/api/admin/resources`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { resource: Resource };
}

export async function updateResource(
  token: string,
  id: string,
  input: {
    categoryId?: string;
    subcategoryId?: string | null;
    title?: string;
    description?: string;
    url?: string;
    isPinned?: boolean;
  }
): Promise<{ resource: Resource }> {
  const res = await fetch(`${API_URL}/api/admin/resources/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { resource: Resource };
}

export async function deleteResource(token: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/admin/resources/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function replaceResourceFile(
  token: string,
  id: string,
  file: File
): Promise<{ resource: Resource }> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`${API_URL}/api/admin/resources/${encodeURIComponent(id)}/file`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { resource: Resource };
}

export async function uploadResourceThumbnail(
  token: string,
  id: string,
  file: File
): Promise<{ resource: Resource }> {
  const formData = new FormData();
  formData.append('thumbnail', file);
  const res = await fetch(`${API_URL}/api/admin/resources/${encodeURIComponent(id)}/thumbnail`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { resource: Resource };
}

export async function deleteResourceThumbnail(
  token: string,
  id: string
): Promise<{ resource: Resource }> {
  const res = await fetch(`${API_URL}/api/admin/resources/${encodeURIComponent(id)}/thumbnail`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { resource: Resource };
}

export async function createCategory(
  token: string,
  input: { name: string; description: string }
): Promise<{ category: Category }> {
  const res = await fetch(`${API_URL}/api/admin/categories`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { category: Category };
}

export async function updateCategory(
  token: string,
  id: string,
  input: { name: string; description?: string }
): Promise<{ category: Category }> {
  const res = await fetch(`${API_URL}/api/admin/categories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { category: Category };
}

export async function reorderCategories(
  token: string,
  ids: string[]
): Promise<{ categories: Category[] }> {
  const res = await fetch(`${API_URL}/api/admin/categories/reorder`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { categories: Category[] };
}

export async function deleteCategory(token: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/admin/categories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function createSubcategory(
  token: string,
  input: { categoryId: string; name: string; description: string }
): Promise<{ subcategory: Subcategory }> {
  const res = await fetch(`${API_URL}/api/admin/subcategories`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { subcategory: Subcategory };
}

export async function updateSubcategory(
  token: string,
  id: string,
  input: { name: string; description?: string }
): Promise<{ subcategory: Subcategory }> {
  const res = await fetch(`${API_URL}/api/admin/subcategories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { subcategory: Subcategory };
}

export async function reorderSubcategories(
  token: string,
  categoryId: string,
  ids: string[]
): Promise<{ subcategories: Subcategory[] }> {
  const res = await fetch(`${API_URL}/api/admin/subcategories/reorder`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ categoryId, ids }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { subcategories: Subcategory[] };
}

export async function deleteSubcategory(token: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/admin/subcategories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function fetchAdminAnalytics(token: string, days = 30): Promise<AdminAnalytics> {
  const res = await fetch(`${API_URL}/api/admin/analytics?days=${encodeURIComponent(String(days))}`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as AdminAnalytics;
}

export async function fetchEcrConfig(token: string): Promise<{ config: EcrConfig }> {
  const res = await fetch(`${API_URL}/api/admin/ecr/config`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { config: EcrConfig };
}

export async function updateEcrConfig(
  token: string,
  input: { submissionKey: string; submissionsOpen: boolean }
): Promise<{ config: EcrConfig }> {
  const res = await fetch(`${API_URL}/api/admin/ecr/config`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { config: EcrConfig };
}

export async function fetchEcrSubmissions(
  token: string,
  filters?: { schoolYear?: string; term?: string; search?: string }
): Promise<{ submissions: EcrSubmission[] }> {
  const params = new URLSearchParams();
  if (filters?.schoolYear) params.set('schoolYear', filters.schoolYear);
  if (filters?.term) params.set('term', filters.term);
  if (filters?.search) params.set('search', filters.search);
  const qs = params.toString();
  const res = await fetch(`${API_URL}/api/admin/ecr/submissions${qs ? `?${qs}` : ''}`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { submissions: EcrSubmission[] };
}

export async function deleteEcrSubmission(token: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/admin/ecr/submissions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function deleteAllEcrSubmissions(
  token: string
): Promise<{ ok: boolean; deleted: number }> {
  const res = await fetch(`${API_URL}/api/admin/ecr/submissions`, {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { ok: boolean; deleted: number };
}

// Admin: Provision & manage Coordinator accounts
export async function fetchCoordinators(token: string): Promise<{ coordinators: CoordinatorAccount[] }> {
  const res = await fetch(`${API_URL}/api/admin/coordinators`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { coordinators: CoordinatorAccount[] };
}

export async function createCoordinator(
  token: string,
  input: { username: string; displayName: string; password: string }
): Promise<{ coordinator: CoordinatorAccount }> {
  const res = await fetch(`${API_URL}/api/admin/coordinators`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { coordinator: CoordinatorAccount };
}

export async function resetCoordinatorPassword(
  token: string,
  id: string,
  password: string
): Promise<void> {
  const res = await fetch(`${API_URL}/api/admin/coordinators/${encodeURIComponent(id)}/password`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function deleteCoordinator(token: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/admin/coordinators/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
}

// Coordinator portal session & read-only data
const COORD_TOKEN_STORAGE_KEY = 'school_portal_coordinator_token';

export function getSavedCoordinatorToken(): string | null {
  try {
    return window.localStorage.getItem(COORD_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveCoordinatorToken(token: string): void {
  try {
    window.localStorage.setItem(COORD_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCoordinatorToken(): void {
  try {
    window.localStorage.removeItem(COORD_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function coordinatorLogin(
  username: string,
  password: string
): Promise<{ token: string; user: { id: string; username: string; displayName: string; role: string } }> {
  const res = await fetch(`${API_URL}/api/coordinator/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as {
    token: string;
    user: { id: string; username: string; displayName: string; role: string };
  };
}

export async function verifyCoordinatorSession(
  token: string
): Promise<{ user: { id: string; username: string; displayName: string; role: string } } | null> {
  const res = await fetch(`${API_URL}/api/coordinator/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as {
    user: { id: string; username: string; displayName: string; role: string };
  };
}

export async function fetchCoordinatorSubmissions(
  token: string
): Promise<{ submissions: EcrSubmission[] }> {
  const res = await fetch(`${API_URL}/api/coordinator/submissions`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { submissions: EcrSubmission[] };
}

export async function fetchCoordinatorNotes(
  token: string
): Promise<{ notes: EcrSubjectNote[] }> {
  const res = await fetch(`${API_URL}/api/coordinator/notes`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { notes: EcrSubjectNote[] };
}

export async function saveCoordinatorNote(
  token: string,
  input: {
    school_year: string;
    term: 'TERM1' | 'TERM2' | 'TERM3';
    subject: string;
    notes: string;
  }
): Promise<{ ok: boolean; note: EcrSubjectNote }> {
  const res = await fetch(`${API_URL}/api/coordinator/notes`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as { ok: boolean; note: EcrSubjectNote };
}

export function formatFileSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
