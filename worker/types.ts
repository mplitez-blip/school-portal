export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  FILES: R2Bucket;
  CORS_ORIGIN?: string;
  JWT_SECRET?: string;
  ADMIN_USERNAME?: string;
  ADMIN_DEFAULT_PASSWORD?: string;
}

export interface JwtUserPayload {
  sub: string;
  username: string;
  role: 'admin';
  exp: number;
  [key: string]: unknown;
}

export interface CoordinatorJwtPayload {
  sub: string;
  username: string;
  displayName: string;
  role: 'coordinator' | 'admin';
  exp: number;
  [key: string]: unknown;
}
