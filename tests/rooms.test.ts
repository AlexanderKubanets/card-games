import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { launch } from './http-fixture.ts';

describe('rooms by invitation', () => {
  let server: Awaited<ReturnType<typeof launch>>;
  beforeEach(async () => { server = await launch(); });
  afterEach(async () => { await server.close(); });

  it('returns a clear error for an unknown room and validates creation', async () => {
    expect(await server.request('/api/rooms/deadbeefdeadbeef/join', { name: 'Гость' }))
      .toMatchObject({ status: 404, data: { error: 'room_not_found' } });
    expect(await server.request('/api/rooms', { name: ' ', mode: 'durak', capacity: 2 }))
      .toMatchObject({ status: 400, data: { error: 'invalid_name' } });
  });

  it('restores a seat in a full room before looking at replacement input', async () => {
    const host = await server.request('/api/rooms', { name: ' Аня ', mode: 'durak', capacity: 2 });
    const path = `/api/rooms/${host.data.room.code}`;
    expect(host.data.invitePath).toBe(`/room/${host.data.room.code}`);
    expect(host.cookieHeader).toMatch(/HttpOnly.*SameSite=Lax/);
    expect(host.data.room.players[0].name).toBe('Аня');
    const guest = await server.request(path + '/join', { name: 'Борис' });
    expect(await server.request(path, undefined, guest.cookie))
      .toMatchObject({ status: 200, data: { seatId: guest.data.seatId } });
    expect(await server.request(path + '/join', {}, guest.cookie))
      .toMatchObject({ status: 200, data: { seatId: guest.data.seatId } });
    expect(await server.request(path + '/join', { name: 'Вера' }))
      .toMatchObject({ status: 409, data: { error: 'room_full', message: 'Комната заполнена' } });
  });

  it('uses the same guest session for independent seats in different rooms', async () => {
    const first = await server.request('/api/rooms', { name: 'Аня', mode: 'chests', capacity: 3 });
    const second = await server.request('/api/rooms', { name: 'Аня', mode: 'bluff', capacity: 4 }, first.cookie);
    expect(second.cookie).toBe(first.cookie);
    expect(second.data.seatId).not.toBe(first.data.seatId);
    expect(await server.request('/api/rooms/' + first.data.room.code, undefined, second.cookie))
      .toMatchObject({ data: { seatId: first.data.seatId } });
  });

  it('recovers the first join with the invitation cookie if the join response was lost', async () => {
    const host = await server.request('/api/rooms', { name: 'Аня', mode: 'durak', capacity: 2 });
    const path = `/api/rooms/${host.data.room.code}`;
    const invitation = await server.request(path);
    expect(invitation).toMatchObject({ status: 200, data: { seatId: null } });
    expect(invitation.cookieHeader).toMatch(/HttpOnly.*SameSite=Lax/);
    await server.request(path + '/join', { name: 'Борис' }, invitation.cookie);
    const retry = await server.request(path + '/join', { name: 'Борис' }, invitation.cookie);
    expect(retry).toMatchObject({
      status: 200, data: { seatId: expect.any(String), room: { occupiedSeats: 2 } },
    });
  });

  it.each([5, 6])('keeps seats for a table of %i', async capacity => {
    const host = await server.request('/api/rooms', { name: 'Аня', mode: 'chests', capacity });
    const path = `/api/rooms/${host.data.room.code}`;
    const guests = [];
    for (let index = 1; index < capacity; index++) {
      guests.push(await server.request(path + '/join', { name: `Игрок ${index}` }));
    }
    expect(guests.at(-1)?.data.room.players).toHaveLength(capacity);
    expect(await server.request(path + '/join', { name: 'Лишний гость' }))
      .toMatchObject({ status: 409, data: { error: 'room_full' } });
    expect(await server.request(path, undefined, guests[0].cookie))
      .toMatchObject({ data: { seatId: guests[0].data.seatId } });
  });
});
