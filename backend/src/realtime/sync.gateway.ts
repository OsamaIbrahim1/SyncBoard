import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { isUUID } from 'class-validator';
import { Subscription } from 'rxjs';
import { Namespace, Socket } from 'socket.io';
import { AccessService } from '../boards/access.service';
import { BoardEventsService } from '../events/board-events.service';
import { PrismaService } from '../prisma/prisma.service';

interface SocketData {
  user?: { id: string; name: string };
}

export const boardRoom = (boardId: string) => `board:${boardId}`;
const isBoardRoom = (room: string) => room.startsWith('board:');

type Ack = { ok: true; presence?: PresenceUser[] } | { ok: false; error: string };
interface PresenceUser {
  id: string;
  name: string;
}

// Browsers connect to the /sync namespace with their access token, join a board room, and then receive:
//   board:event   every change made through the REST API (card.created, card.moved, ...)
//   presence      who is looking at the board right now
//   card:editing  who is editing which card (so others can show a "Sara is editing" hint)
// Writes do NOT go through the socket: they use REST, which checks permissions and versions in one place.
@WebSocketGateway({ namespace: '/sync' })
export class SyncGateway implements OnGatewayConnection, OnModuleInit, OnModuleDestroy {
  @WebSocketServer()
  server!: Namespace;
  private subscription?: Subscription;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: BoardEventsService,
  ) {}

  onModuleInit() {
    this.subscription = this.events.stream$.subscribe((event) => {
      this.server.to(boardRoom(event.boardId)).emit('board:event', event);
    });
  }

  onModuleDestroy() {
    this.subscription?.unsubscribe();
  }

  async handleConnection(client: Socket) {
    try {
      const token = (client.handshake.auth as { token?: unknown } | undefined)?.token;
      if (typeof token !== 'string' || token.length === 0) throw new Error('missing token');
      const payload = await this.jwt.verifyAsync<{ sub: string; exp: number }>(token, {
        secret: this.config.getOrThrow<string>('JWT_SECRET'),
      });
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, name: true } });
      if (!user) throw new Error('unknown user');
      (client.data as SocketData).user = user;

      // A connection must not outlive the token it was opened with; the browser reconnects with a fresh one.
      const timer = setTimeout(() => client.disconnect(true), Math.max(payload.exp * 1000 - Date.now(), 0));
      client.once('disconnect', () => clearTimeout(timer));

      // 'disconnecting' fires while the socket is still in its rooms, so we know which boards to update.
      client.on('disconnecting', () => {
        for (const room of client.rooms) {
          if (isBoardRoom(room)) void this.broadcastPresence(room, client.id);
        }
      });
      client.emit('sync:ready', { user });
    } catch {
      client.emit('sync:error', { code: 'UNAUTHORIZED', message: 'Invalid or expired token' });
      client.disconnect(true);
    }
  }

  @SubscribeMessage('board:join')
  async join(@ConnectedSocket() client: Socket, @MessageBody() body: { boardId?: unknown }): Promise<Ack> {
    const user = (client.data as SocketData).user;
    if (!user) return { ok: false, error: 'Not authenticated' };
    if (typeof body?.boardId !== 'string' || !isUUID(body.boardId)) return { ok: false, error: 'boardId must be a UUID' };
    try {
      await this.access.assert(body.boardId, user.id, 'VIEWER');
    } catch {
      return { ok: false, error: 'Board not found' };
    }
    const room = boardRoom(body.boardId);
    await client.join(room);
    const presence = await this.broadcastPresence(room);
    return { ok: true, presence };
  }

  @SubscribeMessage('board:leave')
  async leave(@ConnectedSocket() client: Socket, @MessageBody() body: { boardId?: unknown }): Promise<Ack> {
    if (typeof body?.boardId !== 'string') return { ok: false, error: 'boardId is required' };
    const room = boardRoom(body.boardId);
    await client.leave(room);
    await this.broadcastPresence(room);
    return { ok: true };
  }

  // Relayed, never stored. Only sockets that joined the board can send it.
  @SubscribeMessage('card:editing')
  editing(@ConnectedSocket() client: Socket, @MessageBody() body: { boardId?: unknown; cardId?: unknown; editing?: unknown }) {
    const user = (client.data as SocketData).user;
    if (!user || typeof body?.boardId !== 'string' || typeof body.cardId !== 'string') return;
    const room = boardRoom(body.boardId);
    if (!client.rooms.has(room)) return;
    client.to(room).emit('card:editing', { cardId: body.cardId, editing: body.editing === true, user });
  }

  /** Everyone currently in the room, one entry per person (several tabs count once). */
  private async broadcastPresence(room: string, leavingSocketId?: string): Promise<PresenceUser[]> {
    const sockets = await this.server.in(room).fetchSockets();
    const seen = new Map<string, PresenceUser>();
    for (const s of sockets) {
      const u = (s.data as SocketData).user;
      if (u && s.id !== leavingSocketId) seen.set(u.id, { id: u.id, name: u.name });
    }
    const presence = [...seen.values()];
    this.server.to(room).emit('presence', { boardId: room.slice('board:'.length), users: presence });
    return presence;
  }
}
