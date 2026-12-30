/// <reference types="vite/client" />
/** Set at build time (till/vite.config.ts). */
declare const __TILL_VERSION__: string;
declare module 'bcryptjs/original' {
  export { default } from 'bcryptjs';
}
