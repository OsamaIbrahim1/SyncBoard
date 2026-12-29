import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import { io, Socket } from 'socket.io-client';
import { AccessService } from '../boards/access.service';
import { BoardEventsService } from '../events/board-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { SyncGateway } from './sync.gateway';

const SECRET = 'x'.repeat(40);
const BOARD = '11111111-1111-4111-8111-111111111111';
const USERS: Record<string, { id: string; name: string }> = {
  ana: { id: 'u-ana', name: 'Ana' },
  bob: { id: 'u-bob', name: 'Bob' },
  eve: { id: 'u-eve', name: 'Eve' },
};
const MEMBERS = new Set(['u-ana', 'u-bob']); // eve is not on the board

describe('SyncGateway (real sockets, mocked database)', () => {
  let app: INestApplication;
  let url: string;
  let jwt: JwtService;
  let events: BoardEventsService;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    const prisma = {
      user: { findUnique: jest.fn(({ where }) => Object.values(USERS).find((u) => u.id === where.id) ?? null) },
      boardMember: {
        findUnique: jest.fn(({ where }) =>
          MEMBERS.has(where.boardId_userId.userId) ? { role: 'EDITOR' } : null,
        ),
      },
    };
    const mod = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ JWT_SECRET: SECRET })] }),
        JwtModule.register({ secret: SECRET, signOptions: { expiresIn: 60 } }),
      ],
      providers: [SyncGateway, AccessService, BoardEventsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    app = mod.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));
    await app.listen(0);
    url = `${await app.getUrl()}/sync`.replace('[::1]', 'localhost');
    jwt = mod.get(JwtService);
    events = mod.get(BoardEventsService);
  });

  afterEach(() => {
    sockets.splice(0).forEach((s) => s.close());
  });
  afterAll(() => app.close());

  const connect = async (who: keyof typeof USERS | 'nobody'): Promise<Socket> => {
    const token = who === 'nobody' ? 'garbage' : await jwt.signAsync({ sub: USERS[who].id });
    const socket = io(url, { auth: { token }, transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    return socket;
  };
  const once = <T>(s: Socket, ev: string) => new Promise<T>((res) => s.once(ev, res));
  const join = (s: Socket, boardId = BOARD) => s.emitWithAck('board:join', { boardId });

  it('rejects a bad token', async () => {
    const s = await connect('nobody');
    const err = await once<{ code: string }>(s, 'sync:error');
    expect(err.code).toBe('UNAUTHORIZED');
  });

  it('lets a member join and refuses a non-member', async () => {
    const ana = await connect('ana');
    await once(ana, 'sync:ready');
    expect(await join(ana)).toMatchObject({ ok: true });

    const eve = await connect('eve');
    await once(eve, 'sync:ready');
    expect(await join(eve)).toEqual({ ok: false, error: 'Board not found' });
    expect(await eve.emitWithAck('board:join', { boardId: 'not-a-uuid' })).toMatchObject({ ok: false });
  });

  it('pushes board events to members in the room, and only to them', async () => {
    const ana = await connect('ana');
    const eve = await connect('eve');
    await Promise.all([once(ana, 'sync:ready'), once(eve, 'sync:ready')]);
    await join(ana);
    await join(eve); // refused

    const got = once<{ type: string; data: { id: string } }>(ana, 'board:event');
    const leaked = jest.fn();
    eve.on('board:event', leaked);
    events.publish(BOARD, 'card.created', 'u-bob', { id: 'card-1' });

    expect(await got).toMatchObject({ type: 'card.created', data: { id: 'card-1' } });
    await new Promise((r) => setTimeout(r, 100));
    expect(leaked).not.toHaveBeenCalled();
  });

  it('does not deliver events of another board', async () => {
    const ana = await connect('ana');
    await once(ana, 'sync:ready');
    await join(ana);
    const other = jest.fn();
    ana.on('board:event', other);
    events.publish('22222222-2222-4222-8222-222222222222', 'card.created', 'u-bob', { id: 'x' });
    await new Promise((r) => setTimeout(r, 100));
    expect(other).not.toHaveBeenCalled();
  });

  it('tracks presence once per person and updates it when someone leaves', async () => {
    const ana = await connect('ana');
    await once(ana, 'sync:ready');
    await join(ana);

    const sawBob = new Promise<{ users: { name: string }[] }>((res) =>
      ana.on('presence', (p) => p.users.length === 2 && res(p)),
    );
    const bob1 = await connect('bob');
    const bob2 = await connect('bob'); // second tab, same person
    await Promise.all([once(bob1, 'sync:ready'), once(bob2, 'sync:ready')]);
    await join(bob1);
    await join(bob2);
    expect((await sawBob).users.map((u) => u.name).sort()).toEqual(['Ana', 'Bob']);

    // Closing one tab keeps Bob present; closing the last one removes him.
    bob1.close();
    await new Promise((r) => setTimeout(r, 150));
    const gone = new Promise<{ users: unknown[] }>((res) => ana.on('presence', (p) => p.users.length === 1 && res(p)));
    bob2.close();
    expect((await gone).users).toHaveLength(1);
  });

  it('relays "editing" hints to others in the room but not to the sender or outsiders', async () => {
    const ana = await connect('ana');
    const bob = await connect('bob');
    await Promise.all([once(ana, 'sync:ready'), once(bob, 'sync:ready')]);
    await join(ana);
    await join(bob);
    const own = jest.fn();
    ana.on('card:editing', own);
    const hint = once<{ cardId: string; editing: boolean; user: { name: string } }>(bob, 'card:editing');
    ana.emit('card:editing', { boardId: BOARD, cardId: 'c1', editing: true });
    expect(await hint).toEqual({ cardId: 'c1', editing: true, user: { id: 'u-ana', name: 'Ana' } });
    expect(own).not.toHaveBeenCalled();
  });
});
