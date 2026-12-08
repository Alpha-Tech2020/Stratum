/// <reference types="vite/client" />
declare const CESIUM_BASE_URL: string;
/** True in the dev server, unit tests and the e2e build; false in production builds. */
declare const __STRATUM_TEST_HOOKS__: boolean;

interface ImportMetaEnv {
  readonly VITE_STRATUM_API_URL?: string;
}
