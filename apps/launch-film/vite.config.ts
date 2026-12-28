import { defineConfig } from 'vite';

// The film page: open http://localhost:5192/ to watch and scrub; scripts/render.mjs renders it with ?film.
export default defineConfig({
  server: { port: 5192, strictPort: false, host: '127.0.0.1' },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
