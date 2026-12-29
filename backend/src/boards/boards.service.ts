import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { keyBetween } from '../common/fractional-index';
import { ORDER } from '../common/ordering';
import { BoardEventsService } from '../events/board-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccessService } from './access.service';
import { AddMemberDto, CreateBoardDto } from './dto/boards.dto';

export const logActivity = (
  tx: Prisma.TransactionClient,
  boardId: string,
  userId: string,
  type: string,
  payload: Prisma.InputJsonValue,
) => tx.activity.create({ data: { boardId, userId, type, payload } });

const DEFAULT_COLUMNS = ['To do', 'Doing', 'Done'];

@Injectable()
export class BoardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: BoardEventsService,
  ) {}

  async create(userId: string, dto: CreateBoardDto) {
    let prev: string | null = null;
    const columns = DEFAULT_COLUMNS.map((title) => ({ title, position: (prev = keyBetween(prev, null)) }));
    const board = await this.prisma.$transaction(async (tx) => {
      const created = await tx.board.create({
        data: {
          title: dto.title,
          members: { create: { userId, role: 'OWNER' } },
          columns: { create: columns },
        },
      });
      await logActivity(tx, created.id, userId, 'board.created', { title: created.title });
      return created;
    });
    return this.get(userId, board.id);
  }

  list(userId: string) {
    return this.prisma.board.findMany({
      where: { members: { some: { userId } } },
      select: { id: true, title: true, createdAt: true, members: { where: { userId }, select: { role: true } } },
      orderBy: { createdAt: 'desc' },
    }).then((boards) =>
      boards.map((b) => ({ id: b.id, title: b.title, createdAt: b.createdAt, role: b.members[0].role })),
    );
  }

  /** The whole board in one call: members, columns and cards, all in display order. */
  async get(userId: string, boardId: string) {
    const role = await this.access.assert(boardId, userId, 'VIEWER');
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      include: {
        members: { include: { user: { select: { name: true } } } },
        columns: { orderBy: ORDER, include: { cards: { orderBy: ORDER } } },
      },
    });
    if (!board) throw new NotFoundException('Board not found');
    return {
      id: board.id,
      title: board.title,
      myRole: role,
      members: board.members.map((m) => ({ userId: m.userId, name: m.user.name, role: m.role })),
      columns: board.columns,
    };
  }

  async addMember(userId: string, boardId: string, dto: AddMemberDto) {
    await this.access.assert(boardId, userId, 'OWNER');
    const invitee = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true, name: true } });
    if (!invitee) throw new NotFoundException('No account with this email. Ask them to register first.');
    const existing = await this.prisma.boardMember.findUnique({
      where: { boardId_userId: { boardId, userId: invitee.id } },
    });
    if (existing?.role === 'OWNER') throw new ConflictException('The owner cannot be changed');
    await this.prisma.$transaction(async (tx) => {
      await tx.boardMember.upsert({
        where: { boardId_userId: { boardId, userId: invitee.id } },
        create: { boardId, userId: invitee.id, role: dto.role },
        update: { role: dto.role },
      });
      await logActivity(tx, boardId, userId, 'member.added', { userId: invitee.id, role: dto.role });
    });
    const member = { userId: invitee.id, name: invitee.name, role: dto.role };
    this.events.publish(boardId, 'member.added', userId, member);
    return member;
  }

  async activity(userId: string, boardId: string, limit: number) {
    await this.access.assert(boardId, userId, 'VIEWER');
    const rows = await this.prisma.activity.findMany({
      where: { boardId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
      include: { user: { select: { name: true } } },
    });
    return rows.map((a) => ({ id: a.id, type: a.type, payload: a.payload, at: a.createdAt, by: { id: a.userId, name: a.user.name } }));
  }
}
