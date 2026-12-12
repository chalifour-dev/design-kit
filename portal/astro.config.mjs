import { defineConfig } from 'astro/config';

// Every script and stylesheet ships as a file, never inline, so the server's
// Content-Security-Policy can be `script-src 'self'; style-src 'self'` with
// no hashes or nonces (see templates/portal-hosting/nginx).
// PORTAL_BASE is the path the site is served under (`/repo` on a GitHub
// Pages project site); scripts/build.mjs sets it from --base.
export default defineConfig({
  base: process.env.PORTAL_BASE || '/',
  build: { inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
  devToolbar: { enabled: false },
});
