import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BoardEventsService } from '../events/board-events.service';
import { ORDER, planPosition } from '../common/ordering';
import { PrismaService } from '../prisma/prisma.service';
import { AccessService } from './access.service';
import { logActivity } from './boards.service';
import { CreateCardDto, MoveCardDto, UpdateCardDto } from './dto/boards.dto';

@Injectable()
export class CardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: BoardEventsService,
  ) {}

  async create(userId: string, columnId: string, dto: CreateCardDto) {
    const col = await this.prisma.boardColumn.findUnique({ where: { id: columnId }, select: { id: true, boardId: true } });
    if (!col) throw new NotFoundException('Column not found');
    await this.access.assert(col.boardId, userId, 'EDITOR');
    const { card, rebalanced } = await this.prisma.$transaction(async (tx) => {
      const siblings = await tx.card.findMany({ where: { columnId }, orderBy: ORDER, select: { id: true, position: true } });
      const plan = planPosition(siblings, dto);
      for (const s of plan.rebalanced) {
        await tx.card.update({ where: { id: s.id }, data: { position: s.position, version: { increment: 1 } } });
      }
      const created = await tx.card.create({
        data: { boardId: col.boardId, columnId, title: dto.title, description: dto.description ?? '', position: plan.position, createdById: userId },
      });
      await logActivity(tx, col.boardId, userId, 'card.created', { cardId: created.id, title: created.title, columnId });
      return { card: created, rebalanced: plan.rebalanced };
    });
    this.publishRebalance(col.boardId, userId, columnId, rebalanced);
    this.events.publish(col.boardId, 'card.created', userId, card);
    return card;
  }

  async update(userId: string, cardId: string, dto: UpdateCardDto) {
    const existing = await this.find(cardId);
    await this.access.assert(existing.boardId, userId, 'EDITOR');
    if (dto.title === undefined && dto.description === undefined) throw new BadRequestException('Nothing to update');
    const card = await this.prisma.$transaction(async (tx) => {
      // The version check and the write are ONE statement, so two people saving at once cannot both win.
      const { count } = await tx.card.updateMany({
        where: { id: cardId, version: dto.expectedVersion },
        data: { title: dto.title, description: dto.description, version: { increment: 1 } },
      });
      if (count === 0) await this.conflict(tx.card.findUnique({ where: { id: cardId } }));
      await logActivity(tx, existing.boardId, userId, 'card.updated', { cardId });
      return tx.card.findUniqueOrThrow({ where: { id: cardId } });
    });
    this.events.publish(existing.boardId, 'card.updated', userId, card);
    return card;
  }

  async move(userId: string, cardId: string, dto: MoveCardDto) {
    const existing = await this.find(cardId);
    await this.access.assert(existing.boardId, userId, 'EDITOR');
    const { card, rebalanced } = await this.prisma.$transaction(async (tx) => {
      const target = await tx.boardColumn.findFirst({ where: { id: dto.columnId, boardId: existing.boardId }, select: { id: true } });
      if (!target) throw new BadRequestException('columnId must be a column of the same board');
      const siblings = await tx.card.findMany({
        where: { columnId: dto.columnId, id: { not: cardId } },
        orderBy: ORDER,
        select: { id: true, position: true },
      });
      const plan = planPosition(siblings, dto);
      for (const s of plan.rebalanced) {
        await tx.card.update({ where: { id: s.id }, data: { position: s.position, version: { increment: 1 } } });
      }
      const { count } = await tx.card.updateMany({
        where: { id: cardId, ...(dto.expectedVersion ? { version: dto.expectedVersion } : {}) },
        data: { columnId: dto.columnId, position: plan.position, version: { increment: 1 } },
      });
      if (count === 0) await this.conflict(tx.card.findUnique({ where: { id: cardId } }));
      await logActivity(tx, existing.boardId, userId, 'card.moved', { cardId, from: existing.columnId, to: dto.columnId });
      return { card: await tx.card.findUniqueOrThrow({ where: { id: cardId } }), rebalanced: plan.rebalanced };
    });
    this.publishRebalance(existing.boardId, userId, dto.columnId, rebalanced);
    this.events.publish(existing.boardId, 'card.moved', userId, { ...card, fromColumnId: existing.columnId });
    return card;
  }

  async remove(userId: string, cardId: string) {
    const existing = await this.find(cardId);
    await this.access.assert(existing.boardId, userId, 'EDITOR');
    await this.prisma.$transaction(async (tx) => {
      await tx.card.delete({ where: { id: cardId } });
      await logActivity(tx, existing.boardId, userId, 'card.deleted', { cardId, title: existing.title });
    });
    this.events.publish(existing.boardId, 'card.deleted', userId, { id: cardId, columnId: existing.columnId });
  }

  private async find(cardId: string) {
    const card = await this.prisma.card.findUnique({ where: { id: cardId }, select: { id: true, boardId: true, columnId: true, title: true } });
    if (!card) throw new NotFoundException('Card not found');
    return card;
  }

  private async conflict(current: Promise<unknown>): Promise<never> {
    const row = await current;
    if (!row) throw new NotFoundException('Card not found'); // deleted while you were editing
    throw new ConflictException({ message: 'Card was changed by someone else', current: row });
  }

  private publishRebalance(boardId: string, actorId: string, parentId: string, items: { id: string; position: string }[]) {
    if (items.length) this.events.publish(boardId, 'positions.rebalanced', actorId, { kind: 'card', parentId, items });
  }
}
