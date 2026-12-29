import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BoardEventsService } from '../events/board-events.service';
import { ORDER, planPosition } from '../common/ordering';
import { PrismaService } from '../prisma/prisma.service';
import { AccessService } from './access.service';
import { logActivity } from './boards.service';
import { CreateColumnDto, MoveColumnDto, UpdateColumnDto } from './dto/boards.dto';

@Injectable()
export class ColumnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: BoardEventsService,
  ) {}

  async create(userId: string, boardId: string, dto: CreateColumnDto) {
    await this.access.assert(boardId, userId, 'EDITOR');
    const { column, rebalanced } = await this.prisma.$transaction(async (tx) => {
      const siblings = await tx.boardColumn.findMany({ where: { boardId }, orderBy: ORDER, select: { id: true, position: true } });
      const plan = planPosition(siblings, dto);
      for (const s of plan.rebalanced) {
        await tx.boardColumn.update({ where: { id: s.id }, data: { position: s.position, version: { increment: 1 } } });
      }
      const created = await tx.boardColumn.create({ data: { boardId, title: dto.title, position: plan.position } });
      await logActivity(tx, boardId, userId, 'column.created', { columnId: created.id, title: created.title });
      return { column: created, rebalanced: plan.rebalanced };
    });
    this.publishRebalance(boardId, userId, 'column', boardId, rebalanced);
    this.events.publish(boardId, 'column.created', userId, { ...column, cards: [] });
    return column;
  }

  async update(userId: string, columnId: string, dto: UpdateColumnDto) {
    const col = await this.find(columnId);
    await this.access.assert(col.boardId, userId, 'EDITOR');
    const column = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.boardColumn.updateMany({
        where: { id: columnId, version: dto.expectedVersion },
        data: { title: dto.title, version: { increment: 1 } },
      });
      if (count === 0) await this.conflict(tx.boardColumn.findUnique({ where: { id: columnId } }));
      await logActivity(tx, col.boardId, userId, 'column.updated', { columnId, title: dto.title });
      return tx.boardColumn.findUniqueOrThrow({ where: { id: columnId } });
    });
    this.events.publish(col.boardId, 'column.updated', userId, column);
    return column;
  }

  async move(userId: string, columnId: string, dto: MoveColumnDto) {
    const col = await this.find(columnId);
    await this.access.assert(col.boardId, userId, 'EDITOR');
    const { column, rebalanced } = await this.prisma.$transaction(async (tx) => {
      const siblings = await tx.boardColumn.findMany({
        where: { boardId: col.boardId, id: { not: columnId } },
        orderBy: ORDER,
        select: { id: true, position: true },
      });
      const plan = planPosition(siblings, dto);
      for (const s of plan.rebalanced) {
        await tx.boardColumn.update({ where: { id: s.id }, data: { position: s.position, version: { increment: 1 } } });
      }
      const { count } = await tx.boardColumn.updateMany({
        where: { id: columnId, ...(dto.expectedVersion ? { version: dto.expectedVersion } : {}) },
        data: { position: plan.position, version: { increment: 1 } },
      });
      if (count === 0) await this.conflict(tx.boardColumn.findUnique({ where: { id: columnId } }));
      await logActivity(tx, col.boardId, userId, 'column.moved', { columnId });
      return { column: await tx.boardColumn.findUniqueOrThrow({ where: { id: columnId } }), rebalanced: plan.rebalanced };
    });
    this.publishRebalance(col.boardId, userId, 'column', col.boardId, rebalanced);
    this.events.publish(col.boardId, 'column.moved', userId, column);
    return column;
  }

  async remove(userId: string, columnId: string) {
    const col = await this.find(columnId);
    await this.access.assert(col.boardId, userId, 'EDITOR');
    await this.prisma.$transaction(async (tx) => {
      await tx.boardColumn.delete({ where: { id: columnId } }); // its cards go with it (onDelete: Cascade)
      await logActivity(tx, col.boardId, userId, 'column.deleted', { columnId, title: col.title });
    });
    this.events.publish(col.boardId, 'column.deleted', userId, { id: columnId });
  }

  private async find(columnId: string) {
    const col = await this.prisma.boardColumn.findUnique({ where: { id: columnId }, select: { id: true, boardId: true, title: true } });
    if (!col) throw new NotFoundException('Column not found');
    return col;
  }

  // 409 carries the current row, so the client can show the newer version or merge instead of guessing.
  private async conflict(current: Promise<unknown>): Promise<never> {
    const row = await current;
    if (!row) throw new NotFoundException('Column not found');
    throw new ConflictException({ message: 'Column was changed by someone else', current: row });
  }

  private publishRebalance(boardId: string, actorId: string, kind: 'card' | 'column', parentId: string, items: { id: string; position: string }[]) {
    if (items.length) this.events.publish(boardId, 'positions.rebalanced', actorId, { kind, parentId, items });
  }
}
