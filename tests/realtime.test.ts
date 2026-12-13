import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { afterEach, expect, it } from 'vitest';
import type { ClientEvents, GameAction, PlayerView, ServerEvents } from '../src/shared/protocol.ts';
import { launch } from './http-fixture.ts';

type Client = Socket<ServerEvents, ClientEvents>;
const clients: Client[] = [];
const servers: Awaited<ReturnType<typeof launch>>[] = [];
const directories: string[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  for (const server of servers.splice(0)) await server.close();
  for (const path of directories.splice(0)) await rm(path, { recursive: true, force: true });
});

async function setup(capacity = 3, mode = 'bluff') {
  const directory = await mkdtemp(join(tmpdir(), 'card-games-'));
  directories.push(directory);
  const options = { databasePath: join(directory, 'games.sqlite'), random: () => 0 };
  const server = await launch(options);
  servers.push(server);
  const host = await server.request('/api/rooms', { name: 'Аня', mode, capacity });
  const code: string = host.data.room.code;
  const path = '/api/rooms/' + code;
  const guest = await server.request(path + '/join', { name: 'Борис' });
  return { server, options, host, guest, code, path };
}

function open(url: string, code: string, cookie?: string, origin?: string) {
  const socket: Client = io(url, {
    forceNew: true,
    auth: { code },
    extraHeaders: { ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}) },
    reconnection: false,
    autoConnect: false,
  });
  clients.push(socket);
  return socket;
}

function nextView(socket: Client, matches: (view: PlayerView) => boolean = () => true) {
  return new Promise<PlayerView>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('room:view', listener);
      reject(new Error('No matching room:view event'));
    }, 2000);
    function listener(view: PlayerView) {
      if (!matches(view)) return;
      clearTimeout(timer);
      socket.off('room:view', listener);
      resolve(view);
    }
    socket.on('room:view', listener);
  });
}

async function connect(url: string, code: string, cookie?: string) {
  const socket = open(url, code, cookie);
  const view = nextView(socket);
  socket.connect();
  return { socket, view: await view };
}

function command(socket: Client, commandId: string, expectedRevision: number, action: GameAction) {
  return socket.timeout(1500).emitWithAck('room:command', { commandId, expectedRevision, action });
}

it('authenticates sockets, starts with the host and restores members after the start', async () => {
  const { server, code, path, host, guest } = await setup();
  const visitor = open(server.url, code);
  const denied = new Promise<Error>(resolve => visitor.once('connect_error', resolve));
  visitor.connect();
  expect(await denied).toMatchObject({ message: 'not_a_member' });

  const a = await connect(server.url, code, host.cookie);
  const b = await connect(server.url, code, guest.cookie);
  expect(await command(b.socket, 'guest-start', b.view.room.revision, { type: 'room.start' }))
    .toMatchObject({ ok: false, error: 'host_only' });
  const playing = nextView(b.socket, view => view.room.status === 'playing');
  expect(await command(a.socket, 'start', b.view.room.revision, { type: 'room.start' }))
    .toMatchObject({ ok: true, revision: b.view.room.revision + 1 });
  expect((await playing).game?.turnSeatId).toBe(host.data.seatId);
  expect(await server.request(path + '/join', { name: 'Вера' }))
    .toMatchObject({ status: 409, data: { error: 'room_started' } });

  const disconnected = nextView(a.socket, view => view.room.players.some(player =>
    player.seatId === guest.data.seatId && !player.connected));
  b.socket.disconnect();
  await disconnected;
  const restored = await server.request(path + '/join', {}, guest.cookie);
  expect(restored).toMatchObject({ data: { seatId: b.view.seatId } });
  expect((await connect(server.url, code, guest.cookie)).view.seatId).toBe(b.view.seatId);
});

it('rejects a start before a second guest joins', async () => {
  const server = await launch();
  servers.push(server);
  const host = await server.request('/api/rooms', { name: 'Аня', mode: 'bluff', capacity: 2 });
  const { socket, view } = await connect(server.url, host.data.room.code, host.cookie);
  expect(await command(socket, 'start', view.room.revision, { type: 'room.start' }))
    .toMatchObject({ ok: false, error: 'need_players', revision: view.room.revision });
});

it('applies one competing command, replays its ack, and recovers private views after restart', async () => {
  const { server, options, code, host, guest } = await setup();
  const a = await connect(server.url, code, host.cookie);
  const b = await connect(server.url, code, guest.cookie);
  const viewA = nextView(a.socket, view => view.game !== null);
  const viewB = nextView(b.socket, view => view.game !== null);
  await command(a.socket, 'start', b.view.room.revision, { type: 'room.start' });
  const started = await viewA;
  const other = await viewB;
  expect(other.game?.hand).toHaveLength(18);
  expect(other.game?.opponents).toEqual([{ seatId: started.seatId, handSize: 18 }]);
  expect(other.game?.actions).toEqual([]);
  expect(JSON.stringify(other)).not.toContain(started.game!.hand[0].id);

  const revision = started.room.revision;
  const action: GameAction = { type: 'bluff.play', rank: 'A', cardIds: [started.game!.hand[0].id] };
  const secondHostTab = await connect(server.url, code, host.cookie);
  const updated = nextView(b.socket, view => view.room.revision > revision);
  const results = await Promise.all([
    command(a.socket, 'first', revision, action),
    command(secondHostTab.socket, 'second', revision, action),
  ]);
  expect(results.filter(result => result.ok)).toHaveLength(1);
  expect(results.filter(result => !result.ok)).toEqual([{ ok: false, revision: revision + 1, error: 'stale_revision' }]);
  expect((await updated).game?.table).toMatchObject({ mode: 'bluff', pileSize: 1, declaredRank: 'A' });
  const winnerIndex = results.findIndex(result => result.ok);
  const acceptedId = winnerIndex === 0 ? 'first' : 'second';

  await server.close();
  const restarted = await launch(options);
  servers.push(restarted);
  const reconnected = await connect(restarted.url, code, host.cookie);
  expect(reconnected.view.room.revision).toBe(revision + 1);
  expect(reconnected.view.game?.hand).toHaveLength(17);
  const fresh = nextView(reconnected.socket);
  expect(await command(reconnected.socket, acceptedId, revision, action)).toEqual(results[winnerIndex]);
  expect((await fresh).room.revision).toBe(revision + 1);
  expect(await command(reconnected.socket, 'invalid', revision + 1, { type: 'bluff.challenge' }))
    .toMatchObject({ ok: false, error: 'invalid_action', revision: revision + 1 });
});

it('rejects browser mutations and sockets from a different origin', async () => {
  const { server, code, path, host } = await setup();
  const response = await fetch(server.url + path + '/join', {
    method: 'POST',
    headers: { Origin: 'https://other.example', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Гость' }),
  });
  expect(response.status).toBe(403);
  const socket = open(server.url, code, host.cookie, 'https://other.example');
  const denied = new Promise<Error>(resolve => socket.once('connect_error', resolve));
  socket.connect();
  expect(await denied).toBeInstanceOf(Error);
});

it('keeps auto-transfer disabled at a four-player Chests table after a disconnect', async () => {
  const { server, code, path, host, guest } = await setup(4, 'chests');
  const third = await server.request(path + '/join', { name: 'Вера' });
  const fourth = await server.request(path + '/join', { name: 'Глеб' });
  const a = await connect(server.url, code, host.cookie);
  const d = await connect(server.url, code, fourth.cookie);
  const playing = nextView(a.socket, view => view.room.status === 'playing');
  await command(a.socket, 'start', d.view.room.revision, { type: 'room.start' });
  const started = await playing;
  const dropped = nextView(a.socket, view => view.room.players.some(player =>
    player.seatId === fourth.data.seatId && !player.connected));
  d.socket.disconnect();
  await dropped;

  const moves: GameAction[] = [
    { type: 'chests.rank', targetSeatId: guest.data.seatId, rank: '8' },
    { type: 'chests.count', count: 1 },
    { type: 'chests.suits', suits: ['clubs'] },
  ];
  let view = started;
  for (const [index, move] of moves.entries()) {
    const revision = view.room.revision;
    const update = nextView(a.socket, view => view.room.revision > revision);
    expect(await command(a.socket, 'guess-' + index, revision, move)).toMatchObject({ ok: true });
    view = await update;
  }
  expect(view.game?.hand.map(card => card.id)).toContain('8-clubs');
  expect(view.game?.hand.map(card => card.id)).not.toContain('8-diamonds');
  expect(view.game?.opponents.find(player => player.seatId === third.data.seatId)?.handSize).toBe(4);
  expect(view.room.players).toHaveLength(4);
});

it('finishes a match, rematches on the same link, and starts with the same seats', async () => {
  const { server, code, path, host, guest } = await setup();
  const a = await connect(server.url, code, host.cookie);
  const b = await connect(server.url, code, guest.cookie);
  let revision = b.view.room.revision;
  const views = [a, b];

  async function act(actor: number, move: GameAction) {
    const updated = views.map(({ socket }) => nextView(socket, view => view.room.revision > revision));
    const result = await command(views[actor].socket, 'revision-' + revision, revision, move);
    expect(result).toMatchObject({ ok: true, revision: revision + 1 });
    const snapshots = await Promise.all(updated);
    revision = result.revision;
    for (const [index, view] of snapshots.entries()) views[index].view = view;
  }

  await act(0, { type: 'room.start' });
  for (let turn = 0; turn < 9; turn++) {
    const actor = turn % 2;
    const hand = views[actor].view.game!.hand;
    await act(actor, { type: 'bluff.play', rank: '6', cardIds: hand.slice(0, 4).map(card => card.id) });
  }
  await act(1, { type: 'bluff.accept' });
  expect(a.view.room.status).toBe('finished');
  expect(a.view.game?.result).toEqual({ type: 'winner', seatId: a.view.seatId });
  await act(0, { type: 'room.rematch' });
  expect(b.view).toMatchObject({ room: { code, status: 'lobby', occupiedSeats: 2, locked: true }, game: null });
  expect(await server.request(path + '/join', { name: 'Новый гость' }))
    .toMatchObject({ status: 409, data: { error: 'room_started' } });
  expect(await server.request(path, undefined, guest.cookie))
    .toMatchObject({ data: { invitePath: '/room/' + code, seatId: b.view.seatId } });
  await act(0, { type: 'room.start' });
  expect(a.view).toMatchObject({ room: { code, status: 'playing', occupiedSeats: 2 } });
  expect(a.view.game?.hand).toHaveLength(18);
  expect(b.view.game?.hand).toHaveLength(18);
});
