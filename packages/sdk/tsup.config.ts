import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/browser.ts'],
  format: 'esm',
  target: 'es2022',
  dts: true,
  clean: true,
});
