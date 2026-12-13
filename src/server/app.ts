import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import { serverRandom } from './games/cards.ts';
import type { Random } from './games/cards.ts';
import { attachRealtime, originAllowed } from './realtime.ts';
import { RoomError, Rooms } from './rooms.ts';
import { newSession, sessionCookie, sessionToken } from './session.ts';
import { RoomStore } from './store.ts';

interface ServerOptions {
  databasePath?: string;
  secureCookies?: boolean;
  publicOrigin?: string;
  webRoot?: string;
  random?: Random;
}

export function createGameServer(options: ServerOptions = {}) {
  const origin = options.publicOrigin ? new URL(options.publicOrigin).origin : undefined;
  const store = new RoomStore(options.databasePath ?? ':memory:');
  const rooms = new Rooms(store, options.random ?? serverRandom);
  const app = express();
  const http = createServer(app);
  const realtime = attachRealtime(http, rooms, origin);
  const secure = options.secureCookies ?? process.env.NODE_ENV === 'production';
  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'POST' && !originAllowed(req, origin)) {
      return res.status(403).json({ error: 'invalid_origin', message: 'Источник запроса недоступен' });
    }
    next();
  });
  app.use('/api', express.json({ limit: '4kb' }));
  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  app.post('/api/rooms', (req, res) => {
    const { code, token } = rooms.create(req.body ?? {}, sessionToken(req.headers.cookie));
    res.setHeader('Set-Cookie', sessionCookie(token, secure));
    res.status(201).json(rooms.entry(code, token, realtime.connected(code)));
  });

  app.get('/api/rooms/:code', (req, res) => {
    const { code } = req.params;
    const existing = sessionToken(req.headers.cookie);
    const token = existing ?? newSession();
    const entry = rooms.entry(code, token, realtime.connected(code));
    if (!existing) res.setHeader('Set-Cookie', sessionCookie(token, secure));
    res.json(entry);
  });

  app.post('/api/rooms/:code/join', (req, res) => {
    const { code } = req.params;
    const { token, joined } = rooms.join(code, req.body ?? {}, sessionToken(req.headers.cookie));
    res.setHeader('Set-Cookie', sessionCookie(token, secure));
    if (joined) realtime.publish(code);
    res.status(joined ? 201 : 200).json(rooms.entry(code, token, realtime.connected(code)));
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found', message: 'Адрес не найден' }));
  const respondToError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof RoomError) return res.status(error.status).json({ error: error.code, message: error.message });
    if (error.status === 400 || error.status === 413) {
      return res.status(error.status).json({ error: 'invalid_body', message: 'Некорректный запрос' });
    }
    console.error('HTTP request failed', error);
    res.status(500).json({ error: 'server_error', message: 'Ошибка сервера' });
  };
  app.use('/api', respondToError);

  if (options.webRoot) {
    const index = resolve(options.webRoot, 'index.html');
    if (existsSync(index)) {
      app.use(express.static(options.webRoot));
      app.get(['/room/:code', '/'], (_req, res) => res.sendFile(index));
    }
  }

  let stopping: Promise<void> | undefined;
  return {
    app,
    http,
    close() {
      stopping ??= realtime.io.close().then(() => { store.close(); });
      return stopping;
    },
  };
}
