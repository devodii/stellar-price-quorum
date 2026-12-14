import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: './spec/quorum.openapi.yaml',
  output: { path: 'packages/types/src/generated', indexFile: false },
  plugins: [{ name: '@hey-api/typescript', enums: 'javascript' }, 'zod'],
});
