import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/worker.ts'],
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  clean: true,
  // Workspace packages are TypeScript source, so they are bundled in.
  noExternal: [/^@forgepay\//],
});
