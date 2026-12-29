'use client';

import { useEffect, useState } from 'react';
import { ActivityItem, Board } from '@/lib/types';

interface Props {
  board: Board;
  /** Changes every time the board changes, so the list refreshes while open. */
  refreshKey: number;
  load(): Promise<ActivityItem[]>;
  close(): void;
}

function describe(a: ActivityItem, board: Board): string {
  const p = a.payload;
  const cardTitle = (id: unknown) => board.columns.flatMap((c) => c.cards).find((c) => c.id === id)?.title;
  const colTitle = (id: unknown) => board.columns.find((c) => c.id === id)?.title;
  switch (a.type) {
    case 'board.created': return 'created the board';
    case 'card.created': return `added "${String(p.title)}"`;
    case 'card.updated': return `edited "${cardTitle(p.cardId) ?? 'a card'}"`;
    case 'card.moved': return `moved "${cardTitle(p.cardId) ?? 'a card'}" to ${colTitle(p.to) ?? 'another column'}`;
    case 'card.deleted': return `deleted "${String(p.title)}"`;
    case 'column.created': return `added the column "${String(p.title)}"`;
    case 'column.updated': return `renamed a column to "${String(p.title)}"`;
    case 'column.moved': return 'reordered the columns';
    case 'column.deleted': return `deleted the column "${String(p.title)}"`;
    case 'member.added': return `added ${board.members.find((m) => m.userId === p.userId)?.name ?? 'someone'} as ${String(p.role).toLowerCase()}`;
    default: return a.type;
  }
}

export function ActivityPanel({ board, refreshKey, load, close }: Props) {
  const [items, setItems] = useState<ActivityItem[] | null>(null);

  useEffect(() => {
    let live = true;
    // Short delay so a burst of changes triggers one reload, not ten.
    const t = setTimeout(() => load().then((rows) => live && setItems(rows)).catch(() => undefined), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [refreshKey, load]);

  return (
    <aside className="panel" aria-label="Activity">
      <div className="row"><h3>Activity</h3><span className="spacer" /><button className="btn" onClick={close} aria-label="Close activity">✕</button></div>
      {items === null && <p className="muted">Loading…</p>}
      <ul className="activity">
        {items?.map((a) => (
          <li key={a.id}>
            <b>{a.by.name}</b> {describe(a, board)}
            <time className="muted" dateTime={a.at}>{new Date(a.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
          </li>
        ))}
      </ul>
    </aside>
  );
}
