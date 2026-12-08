/**
 * Runtime configuration.
 *
 * STRATUM's frontend is fully functional without a backend: catalogue and datasets are
 * bundled static files. The API is optional and is only contacted when a base URL is
 * configured.
 *
 * - Development (`vite`): defaults to "/api", proxied to the local FastAPI service.
 * - Production builds: no API unless VITE_STRATUM_API_URL is set at build time
 *   (e.g. "https://api.example.org"). Set it to an empty string to force static mode.
 */
const raw = import.meta.env.VITE_STRATUM_API_URL as string | undefined;

export const API_BASE: string | null =
  raw !== undefined ? raw.trim().replace(/\/+$/, "") || null : import.meta.env.DEV ? "/api" : null;
