import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { createProxy, loadConfig } from './server/proxy.mjs';

const adoProxy: Plugin = {
  name: 'ado-proxy',
  configureServer: (s) => void s.middlewares.use(createProxy(loadConfig())),
  configurePreviewServer: (s) => void s.middlewares.use(createProxy(loadConfig())),
};

export default defineConfig({
  plugins: [react(), adoProxy],
  // Serves the Material Icon Theme SVGs as /icons/*.svg (and copies them into the build) without bundling 1,200 files.
  publicDir: 'node_modules/material-icon-theme',
  server: { host: 'localhost', port: 5173 },
  preview: { host: 'localhost', port: Number(process.env.PORT ?? 4747), strictPort: true },
  // Local-only tool: shiki's language grammars make big chunks, which is fine here.
  build: { chunkSizeWarningLimit: 4000 },
});
