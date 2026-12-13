import { cp } from 'node:fs/promises';

await cp(new URL('../src/server/migrations/', import.meta.url), new URL('../dist/server/migrations/', import.meta.url), {
  recursive: true,
});
