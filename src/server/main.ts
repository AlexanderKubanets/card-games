import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createGameServer } from './app.ts';

const port = Number(process.env.PORT ?? '3000');
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('PORT must be between 1 and 65535');
const databasePath = resolve(process.env.DATABASE_PATH ?? 'data/cards.sqlite');
mkdirSync(dirname(databasePath), { recursive: true });

const server = createGameServer({
  databasePath,
  publicOrigin: process.env.PUBLIC_ORIGIN,
  webRoot: resolve(process.env.WEB_ROOT ?? 'dist/web'),
});
server.http.listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`Listening on port ${port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().catch(error => {
      console.error(error);
      process.exitCode = 1;
    });
  });
}
