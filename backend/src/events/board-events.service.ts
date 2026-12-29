import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';

export type BoardEventType =
  | 'column.created'
  | 'column.updated'
  | 'column.moved'
  | 'column.deleted'
  | 'card.created'
  | 'card.updated'
  | 'card.moved'
  | 'card.deleted'
  | 'positions.rebalanced'
  | 'member.added';

export interface BoardEvent {
  boardId: string;
  type: BoardEventType;
  actorId: string;
  data: unknown;
  at: string;
}

// The services publish here AFTER the database change is committed. The socket gateway listens and pushes
// the event to everyone in the board's room. Keeping them apart means the REST API works (and is testable)
// without any socket, and the gateway never touches the database for writes.
@Injectable()
export class BoardEventsService {
  private readonly subject = new Subject<BoardEvent>();
  readonly stream$: Observable<BoardEvent> = this.subject.asObservable();

  publish(boardId: string, type: BoardEventType, actorId: string, data: unknown) {
    this.subject.next({ boardId, type, actorId, data, at: new Date().toISOString() });
  }
}
