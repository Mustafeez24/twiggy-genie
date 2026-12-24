import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { shortRevision } from './src/revision.js';

// Capture the revision when the UI is built. The API independently reads it at runtime.
const revision = shortRevision(process.env.RENDER_GIT_COMMIT) ?? 'unversioned';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'twiggy-build-revision',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { name: 'twiggy-revision', content: revision }, injectTo: 'head' },
      ],
    },
  ],
  root: '.',
  build: { outDir: 'dist/public', emptyOutDir: true },
});
