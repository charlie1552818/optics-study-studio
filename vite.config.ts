import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/pdfjs-dist')) {
            return 'pdfjs-vendor';
          }
          if (id.includes('node_modules/katex')) {
            return 'katex-vendor';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5182,
    strictPort: true,
    watch: {
      ignored: ['**/public/docs-enc/**'],
    },
  },
});
