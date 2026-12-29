import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { BoardEventsService } from '../events/board-events.service';
import { AccessService } from './access.service';
import { CardsService } from './cards.service';

const BOARD = 'board-1';
const card = (over: Record<string, unknown> = {}) => ({ id: 'card-1', boardId: BOARD, columnId: 'col-1', title: 'T', version: 3, position: 'i', ...over });

function setup(opts: { role?: string; updateCount?: number; current?: unknown; targetColumn?: unknown } = {}) {
  const tx = {
    card: {
      updateMany: jest.fn().mockResolvedValue({ count: opts.updateCount ?? 1 }),
      findUnique: jest.fn().mockResolvedValue(opts.current ?? card({ version: 4 })),
      findUniqueOrThrow: jest.fn().mockResolvedValue(card({ version: 4 })),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
    },
    boardColumn: { findFirst: jest.fn().mockResolvedValue(opts.targetColumn === undefined ? { id: 'col-2' } : opts.targetColumn) },
    activity: { create: jest.fn() },
  };
  const prisma = {
    card: { findUnique: jest.fn().mockResolvedValue(card()) },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const access = new AccessService({
    boardMember: { findUnique: jest.fn().mockResolvedValue(opts.role === 'NONE' ? null : { role: opts.role ?? 'EDITOR' }) },
  } as never);
  const events = new BoardEventsService();
  const published: unknown[] = [];
  events.stream$.subscribe((e) => published.push(e));
  return { service: new CardsService(prisma as never, access, events), tx, published };
}

describe('CardsService', () => {
  it('saves with the version check inside the same UPDATE and publishes the new card', async () => {
    const { service, tx, published } = setup();
    const result = await service.update('u1', 'card-1', { title: 'New', expectedVersion: 3 });
    expect(tx.card.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'card-1', version: 3 }, data: expect.objectContaining({ version: { increment: 1 } }) }),
    );
    expect(result.version).toBe(4);
    expect(published).toMatchObject([{ type: 'card.updated', boardId: BOARD, actorId: 'u1' }]);
  });

  it('answers 409 with the current card when the version is stale, and publishes nothing', async () => {
    const { service, published } = setup({ updateCount: 0, current: card({ title: 'Changed by Sam', version: 5 }) });
    const err = await service.update('u1', 'card-1', { title: 'Mine', expectedVersion: 3 }).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse()).toMatchObject({ current: { title: 'Changed by Sam', version: 5 } });
    expect(published).toEqual([]);
  });

  it('does not let a viewer edit, move or delete', async () => {
    const { service } = setup({ role: 'VIEWER' });
    await expect(service.update('u1', 'card-1', { title: 'x', expectedVersion: 1 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.move('u1', 'card-1', { columnId: 'col-2' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove('u1', 'card-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses to move a card into a column of another board', async () => {
    const { service, published } = setup({ targetColumn: null });
    await expect(service.move('u1', 'card-1', { columnId: 'other-board-col' })).rejects.toBeInstanceOf(BadRequestException);
    expect(published).toEqual([]);
  });

  it('moves a card, bumps its version and tells the room where it came from', async () => {
    const { service, published } = setup();
    await service.move('u1', 'card-1', { columnId: 'col-2' });
    expect(published).toMatchObject([{ type: 'card.moved', data: { fromColumnId: 'col-1' } }]);
  });

  it('rejects an update with nothing to change', async () => {
    const { service } = setup();
    await expect(service.update('u1', 'card-1', { expectedVersion: 1 })).rejects.toBeInstanceOf(BadRequestException);
  });
});
