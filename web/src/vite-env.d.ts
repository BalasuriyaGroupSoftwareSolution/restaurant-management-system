/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BACKEND_API_URL: string;
  readonly VITE_WEBSITE_URL: string;
  readonly VITE_PORTAL_URL: string;
  readonly VITE_PRODUCT_NAME?: string;
  readonly VITE_DEV_MODE?: string;
  readonly VITE_CAPTCHA_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
