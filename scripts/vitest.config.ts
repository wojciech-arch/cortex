import { defineConfig } from 'vitest/config';

// screens-list.test.ts imports the APORIA web entry, which contains JSX.
export default defineConfig({ esbuild: { jsx: 'automatic' } });
