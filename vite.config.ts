import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5175,
    strictPort: true,
    watch: {
      ignored: ['**/public/models/**'],
    },
  },
  preview: {
    port: 5175,
    strictPort: true,
  },
});
