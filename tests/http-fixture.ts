import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createGameServer } from '../src/server/app.ts';

export async function launch(options: Parameters<typeof createGameServer>[0] = {}) {
  const instance = createGameServer(options);
  instance.http.listen(0, '127.0.0.1');
  await once(instance.http, 'listening');
  const url = `http://127.0.0.1:${(instance.http.address() as AddressInfo).port}`;
  return {
    ...instance,
    url,
    async request(path: string, body?: unknown, cookie?: string) {
      const request = await fetch(url + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(cookie ? { cookie } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return {
        status: request.status,
        cookieHeader: request.headers.get('set-cookie'),
        cookie: request.headers.get('set-cookie')?.split(';')[0],
        data: await request.json(),
      };
    },
  };
}
