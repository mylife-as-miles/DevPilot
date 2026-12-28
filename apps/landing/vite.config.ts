import { defineConfig } from 'vite';

// LANDING_BASE sets the public path when the site is served from a subfolder
// (GitHub Pages serves a project site at /<repository>/).
export default defineConfig({
  base: process.env.LANDING_BASE ?? '/',
  server: { port: 5190, strictPort: false },
  preview: { port: 5191 },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
