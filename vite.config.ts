import { defineConfig } from 'vitest/config';
import { gameBuild, modelFiles } from './tools/build/plugins';

export default defineConfig(({ command }) => ({
  plugins: [gameBuild()],
  // versions and sizes of the baked places, for offline play (src/engine/offline.ts); empty in development
  define: { __MODELS__: JSON.stringify(command === 'build' ? modelFiles() : {}) },
  // Relative base so the build runs from any folder, static host or preview link.
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    sourcemap: false,
    // three.js alone is ~545 kB minified (~134 kB gzipped); that chunk is expected.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Keep three.js in its own file so it is cached between game updates.
        manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : undefined),
      },
    },
  },
  preview: {
    // Sandboxed embeds (iframe without allow-same-origin) load the game's ES modules
    // as a "null" origin, which browsers only allow with this header. Hosts that embed
    // the game this way must send it too (see docs/KNOWN_ISSUES.md).
    headers: { 'Access-Control-Allow-Origin': '*' },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
}));
