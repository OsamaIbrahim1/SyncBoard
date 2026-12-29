export type Role = 'OWNER' | 'EDITOR' | 'VIEWER';

export interface Card {
  id: string;
  boardId: string;
  columnId: string;
  title: string;
  description: string;
  position: string;
  version: number;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface Column {
  id: string;
  boardId: string;
  title: string;
  position: string;
  version: number;
  cards: Card[];
}

export interface Member {
  userId: string;
  name: string;
  role: Role;
}

export interface Board {
  id: string;
  title: string;
  myRole: Role;
  members: Member[];
  columns: Column[];
}

export interface BoardSummary {
  id: string;
  title: string;
  createdAt: string;
  role: Role;
}

export type BoardEventType =
  | 'column.created' | 'column.updated' | 'column.moved' | 'column.deleted'
  | 'card.created' | 'card.updated' | 'card.moved' | 'card.deleted'
  | 'positions.rebalanced' | 'member.added';

export interface BoardEvent {
  boardId: string;
  type: BoardEventType;
  actorId: string;
  data: unknown;
  at: string;
}

export interface PresenceUser {
  id: string;
  name: string;
}

export interface ActivityItem {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  at: string;
  by: PresenceUser;
}
