import { Board, BoardEvent, Card, Column, Member } from './types';

// All the rules for turning "something happened" into the next board state live here, free of React,
// so they can be tested on their own. Two rules keep everyone consistent:
//   1. Anything carrying a version is applied only if it is NEWER than what we hold (late or duplicate
//      events, and the echo of our own requests, are harmless).
//   2. Lists are always ordered by (position, id), the same order the server and every other client use.

export type Action =
  | { type: 'loaded'; board: Board }
  | { type: 'event'; event: BoardEvent }
  | { type: 'upsertCard'; card: Card }
  | { type: 'upsertColumn'; column: Omit<Column, 'cards'> }
  | { type: 'optimisticMove'; cardId: string; columnId: string; position: string };

export type State = Board | null;

const compare = (a: { position: string; id: string }, b: { position: string; id: string }) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export const sortedCards = (cards: Card[]) => [...cards].sort(compare);

function findCard(board: Board, id: string): Card | undefined {
  for (const col of board.columns) {
    const hit = col.cards.find((c) => c.id === id);
    if (hit) return hit;
  }
  return undefined;
}

function withoutCard(board: Board, id: string): Board {
  return { ...board, columns: board.columns.map((col) => (col.cards.some((c) => c.id === id) ? { ...col, cards: col.cards.filter((c) => c.id !== id) } : col)) };
}

function placeCard(board: Board, card: Card): Board {
  return {
    ...board,
    columns: board.columns.map((col) => (col.id === card.columnId ? { ...col, cards: sortedCards([...col.cards.filter((c) => c.id !== card.id), card]) } : col)),
  };
}

function applyCard(board: Board, card: Card, force = false): Board {
  const existing = findCard(board, card.id);
  if (existing && !force && existing.version >= card.version) return board;
  if (!board.columns.some((c) => c.id === card.columnId)) return board;
  return placeCard(withoutCard(board, card.id), card);
}

function applyColumn(board: Board, col: Omit<Column, 'cards'>): Board {
  const existing = board.columns.find((c) => c.id === col.id);
  if (existing && existing.version >= col.version) return board;
  const next: Column = { ...col, cards: existing?.cards ?? [] };
  return { ...board, columns: [...board.columns.filter((c) => c.id !== col.id), next].sort(compare) };
}

function upsertMember(members: Member[], m: Member): Member[] {
  return [...members.filter((x) => x.userId !== m.userId), m];
}

export function reducer(state: State, action: Action): State {
  if (action.type === 'loaded') return action.board;
  if (!state) return state;

  switch (action.type) {
    case 'upsertCard':
      return applyCard(state, action.card);
    case 'upsertColumn':
      return applyColumn(state, action.column);
    case 'optimisticMove': {
      const card = findCard(state, action.cardId);
      // Same version on purpose: the server's answer (version + 1) will replace this guess.
      return card ? applyCard(state, { ...card, columnId: action.columnId, position: action.position }, true) : state;
    }
    case 'event': {
      const { type, data } = action.event;
      switch (type) {
        case 'card.created':
        case 'card.updated':
        case 'card.moved':
          return applyCard(state, data as Card);
        case 'card.deleted':
          return withoutCard(state, (data as { id: string }).id);
        case 'column.created':
        case 'column.updated':
        case 'column.moved':
          return applyColumn(state, data as Column);
        case 'column.deleted':
          return { ...state, columns: state.columns.filter((c) => c.id !== (data as { id: string }).id) };
        case 'positions.rebalanced': {
          const { kind, parentId, items } = data as { kind: 'card' | 'column'; parentId: string; items: { id: string; position: string }[] };
          const pos = new Map(items.map((i) => [i.id, i.position]));
          if (kind === 'column') {
            return { ...state, columns: state.columns.map((c) => (pos.has(c.id) ? { ...c, position: pos.get(c.id)! } : c)).sort(compare) };
          }
          return {
            ...state,
            columns: state.columns.map((c) =>
              c.id === parentId ? { ...c, cards: sortedCards(c.cards.map((k) => (pos.has(k.id) ? { ...k, position: pos.get(k.id)! } : k))) } : c,
            ),
          };
        }
        case 'member.added':
          return { ...state, members: upsertMember(state.members, data as Member) };
      }
    }
  }
}
