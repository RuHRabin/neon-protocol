import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'dist-itch/', 'node_modules/', 'assets-src/', 'tools/blender/test-output/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['tests/smoke/**/*.mjs', 'tools/**/*.mjs'],
    languageOptions: { globals: { location: 'readonly', caches: 'readonly', Response: 'readonly', console: 'readonly', process: 'readonly', setTimeout: 'readonly', document: 'readonly', window: 'readonly', URL: 'readonly', fetch: 'readonly', getComputedStyle: 'readonly', HTMLCanvasElement: 'readonly', Event: 'readonly', localStorage: 'readonly', Buffer: 'readonly' } },
  },
  {
    files: ['tools/build/service-worker.js'],
    languageOptions: { globals: { self: 'readonly', caches: 'readonly', fetch: 'readonly', URL: 'readonly', __FILES__: 'readonly' } },
  },
  {
    // NeonOS (the simulated Linux) must stay pure: no browser, no 3D, no real OS access.
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'NeonOS must not depend on three.js.' },
            { group: ['../engine/*', '../ui/*', '../world/*', '../game/*', '../app/*'], message: 'NeonOS must not import other layers.' },
            { group: ['node:*', 'fs', 'child_process', 'os', 'net', 'http', 'https'], message: 'NeonOS must never touch the real system.' },
          ],
        },
      ],
      'no-restricted-globals': ['error', 'window', 'document', 'fetch', 'localStorage', 'XMLHttpRequest', 'WebSocket', 'navigator'],
      // everything that runs is a generator, also what never has to wait (shell/wait.ts)
      'require-yield': 'off',
      'no-eval': 'error',
      'no-new-func': 'error',
    },
  },
);
