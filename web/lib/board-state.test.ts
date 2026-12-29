import { describe, expect, it } from 'vitest';
import { reducer } from './board-state';
import { Board, BoardEvent, Card } from './types';

const card = (id: string, columnId: string, position: string, version = 1): Card => ({
  id, boardId: 'b', columnId, title: id, description: '', position, version, createdById: 'u', createdAt: '', updatedAt: '',
});
const board = (): Board => ({
  id: 'b', title: 'B', myRole: 'EDITOR', members: [],
  columns: [
    { id: 'todo', boardId: 'b', title: 'To do', position: 'i', version: 1, cards: [card('a', 'todo', 'i'), card('b', 'todo', 'j')] },
    { id: 'done', boardId: 'b', title: 'Done', position: 'j', version: 1, cards: [] },
  ],
});
const ev = (type: BoardEvent['type'], data: unknown): BoardEvent => ({ boardId: 'b', type, actorId: 'x', data, at: '' });
const ids = (s: Board | null, col: string) => s!.columns.find((c) => c.id === col)!.cards.map((c) => c.id);

describe('board reducer', () => {
  it('inserts a created card in position order', () => {
    const s = reducer(board(), { type: 'event', event: ev('card.created', card('n', 'todo', 'i5')) });
    expect(ids(s, 'todo')).toEqual(['a', 'n', 'b']);
  });

  it('ignores an event that is not newer than what we have (duplicates, late events, our own echo)', () => {
    const start = board();
    expect(reducer(start, { type: 'event', event: ev('card.updated', { ...card('a', 'todo', 'i', 1), title: 'old' }) })).toBe(start);
    const s = reducer(start, { type: 'event', event: ev('card.updated', { ...card('a', 'todo', 'i', 2), title: 'new' }) });
    expect(s!.columns[0].cards[0].title).toBe('new');
    expect(reducer(s, { type: 'event', event: ev('card.updated', { ...card('a', 'todo', 'i', 2), title: 'again' }) })).toBe(s);
  });

  it('moves a card to another column', () => {
    const s = reducer(board(), { type: 'event', event: ev('card.moved', { ...card('a', 'done', 'i', 2), fromColumnId: 'todo' }) });
    expect(ids(s, 'todo')).toEqual(['b']);
    expect(ids(s, 'done')).toEqual(['a']);
  });

  it('shows an optimistic move at once and lets the server answer replace it', () => {
    const s1 = reducer(board(), { type: 'optimisticMove', cardId: 'a', columnId: 'done', position: 'i' });
    expect(ids(s1, 'done')).toEqual(['a']);
    expect(s1!.columns[1].cards[0].version).toBe(1);
    const s2 = reducer(s1, { type: 'upsertCard', card: card('a', 'done', 'i', 2) });
    expect(s2!.columns[1].cards[0].version).toBe(2);
  });

  it('removes deleted cards and columns', () => {
    let s = reducer(board(), { type: 'event', event: ev('card.deleted', { id: 'a', columnId: 'todo' }) });
    expect(ids(s, 'todo')).toEqual(['b']);
    s = reducer(s, { type: 'event', event: ev('column.deleted', { id: 'done' }) });
    expect(s!.columns.map((c) => c.id)).toEqual(['todo']);
  });

  it('adds and renames columns without losing their cards', () => {
    let s = reducer(board(), { type: 'event', event: ev('column.created', { id: 'mid', boardId: 'b', title: 'Mid', position: 'i5', version: 1, cards: [] }) });
    expect(s!.columns.map((c) => c.id)).toEqual(['todo', 'mid', 'done']);
    s = reducer(s, { type: 'event', event: ev('column.updated', { id: 'todo', boardId: 'b', title: 'Backlog', position: 'i', version: 2 }) });
    expect(s!.columns[0].title).toBe('Backlog');
    expect(ids(s, 'todo')).toEqual(['a', 'b']);
  });

  it('applies rebalanced positions', () => {
    const s = reducer(board(), { type: 'event', event: ev('positions.rebalanced', { kind: 'card', parentId: 'todo', items: [{ id: 'a', position: 'k' }] }) });
    expect(ids(s, 'todo')).toEqual(['b', 'a']);
  });

  it('keeps one entry per member', () => {
    let s = reducer(board(), { type: 'event', event: ev('member.added', { userId: 'u2', name: 'Bob', role: 'VIEWER' }) });
    s = reducer(s, { type: 'event', event: ev('member.added', { userId: 'u2', name: 'Bob', role: 'EDITOR' }) });
    expect(s!.members).toEqual([{ userId: 'u2', name: 'Bob', role: 'EDITOR' }]);
  });
});
