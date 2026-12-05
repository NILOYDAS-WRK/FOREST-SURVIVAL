/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173 },
  optimizeDeps: {
    // Havok ships a .wasm file that must not be pre-bundled.
    exclude: ['@babylonjs/havok'],
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
  },
});
