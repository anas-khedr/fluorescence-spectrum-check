import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the built site works from any path, including a static host
// that serves it from a subdirectory.
export default defineConfig({
    base: './',
    plugins: [react()],
    build: { outDir: 'dist', sourcemap: false },
});
