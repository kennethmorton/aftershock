import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  // Rapier carries its WebAssembly inside its JavaScript, so its chunk is big on purpose.
  build: { outDir: 'dist', chunkSizeWarningLimit: 5000 },
});
