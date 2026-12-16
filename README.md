# School Teacher Portal (Hono + Astro on Cloudflare Workers)

A lightweight, teacher-friendly school portal combining a static **Astro** frontend and a **Hono** REST API inside a **single Cloudflare Worker** (**Workers Static Assets + D1 + R2**)—ready for a future native **Android** app sharing the exact same `/api/*` endpoints.

## Architecture

```text
school-portal/
├── migrations/          # Cloudflare D1 SQL migrations
├── public/              # Static assets (favicon.svg, manifest.webmanifest)
├── src/                 # Astro static frontend & shared types/Zod schemas
│   ├── layouts/
│   ├── lib/
│   ├── pages/
│   ├── shared/
│   └── styles/
├── worker/              # Hono API + vanity /download/:slug + dynamic /favicon
├── astro.config.mjs
└── wrangler.jsonc       # Unified "school-portal" Worker (Assets + D1 + R2)
```

### Features
- **Zero-login Teacher Portal (`/`)**: Clear sidebar navigation by category and subcategory, instant search, "Most Accessed" view, and file download cards with optional screenshot previews.
- **Admin Dashboard (`/admin`)**:
  - Live analytics dashboard (KPIs, daily trend chart, top resources, category breakdown).
  - Change the **School Name**, subtitle, optional announcement banner, and school logo (stored in R2).
  - Add, rename, or remove categories and subcategories.
  - Add external submission links (Google Forms, Docs, etc.) or upload files (`.pdf`, `.docx`, `.xlsx`, etc. up to 25 MB) directly to **Cloudflare R2** with vanity `/download/<slug>` URLs.
  - Pin/unpin, edit, replace files, upload preview screenshots, and delete items.
  - Change the admin password from the dashboard.
- **Mobile & Android-Ready**: Includes a PWA manifest so teachers can "Add to Home Screen" now, plus clean JSON endpoints under `/api/*` for a future Android app.

---

## Local Development

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Initialize the local D1 database (schema + starter items):**
   ```bash
   npm run db:migrate:local
   ```

3. **Run locally (two options):**
   - **All-in-one preview** (builds Astro and serves frontend + API on `http://localhost:8787`):
     ```bash
     npm run preview
     ```
   - **Hot-reload frontend dev** (run in two terminals; Astro proxies `/api/*`, `/download/*`, and `/favicon` to port `8787`):
     ```bash
     npm run dev:worker   # Terminal 1: Worker + D1 + R2 on :8787
     npm run dev          # Terminal 2: Astro dev server on :4321
     ```

4. **Open in your browser:**
   - Teacher Portal: `http://localhost:8787` (or `http://localhost:4321` with hot reload)
   - Admin Dashboard: `/admin`
   - Default local admin login: **`admin`** / **`school1234`** *(change immediately in Admin -> School Settings)*

---

## Deploying to Cloudflare (Single Worker)

### 1. Create Cloudflare D1 Database & R2 Bucket (first-time setup)
```bash
npx wrangler login
npx wrangler d1 create school-portal-db
npx wrangler r2 bucket create school-portal-files
```
Copy the `database_id` printed by `wrangler d1 create` into `wrangler.jsonc`.

### 2. Apply Remote D1 Migrations & Set Secrets
```bash
npm run db:migrate:remote

# Set production JWT secret (use a long random string)
npx wrangler secret put JWT_SECRET

# Optional: set an initial admin password before your first login
npx wrangler secret put ADMIN_DEFAULT_PASSWORD
```

### 3. Build & Deploy
```bash
npm run deploy
```
This builds Astro into `dist/` and deploys the single `school-portal` Worker with both the static frontend and the Hono API on the same domain.

---

## REST API Reference (For Future Android App)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Health check |
| `GET` | `/api/portal` | Public | Returns `{ settings, categories, subcategories, resources }` in one request |
| `GET` | `/api/files/:id` | Public | Streams a file download directly from R2 |
| `GET` | `/download/:slug` | Public | Vanity file download URL |
| `POST` | `/api/auth/login` | Public | Returns `{ token, user }` JWT Bearer token |
| `GET` | `/api/auth/me` | Bearer | Verifies admin token |
| `POST` | `/api/auth/change-password` | Bearer | Updates admin password |
| `PATCH` | `/api/admin/settings` | Bearer | Updates `schoolName`, `tagline`, `announcement` |
| `POST` / `PATCH` / `DELETE` | `/api/admin/categories[/:id]` | Bearer | Create, rename, or delete categories |
| `POST` / `PATCH` / `DELETE` | `/api/admin/subcategories[/:id]` | Bearer | Create, rename, or delete subcategories |
| `POST` / `PATCH` / `DELETE` | `/api/admin/resources[/:id]` | Bearer | Create, edit, or delete links and R2 files |
