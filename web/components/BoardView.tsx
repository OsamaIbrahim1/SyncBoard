'use client';

import {
  closestCorners, DndContext, DragEndEvent, DragOverEvent, DragOverlay, DragStartEvent, KeyboardSensor, PointerSensor, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Link from 'next/link';
import { FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { useRequireAuth } from '@/lib/auth';
import { reducer, State } from '@/lib/board-state';
import { keyBetween } from '@/lib/fractional-index';
import { useBoardSocket } from '@/lib/use-board-socket';
import { ActivityItem, Board, Card, Column, Member, PresenceUser } from '@/lib/types';
import { ActivityPanel } from './ActivityPanel';
import { CardModal } from './CardModal';
import { ShareDialog } from './ShareDialog';

type Draft = Record<string, string[]>; // column id -> card ids, only while a drag is in progress
const COL = 'col:';

const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

function Avatar({ user }: { user: PresenceUser }) {
  return <span className="avatar" title={user.name} style={{ background: `hsl(${hue(user.id)} 35% 38%)` }}>{initials(user.name)}</span>;
}

function CardBody({ card, editor }: { card: Card; editor?: PresenceUser }) {
  return (
    <>
      <span className="card-title">{card.title}</span>
      {card.description && <span className="card-desc">{card.description}</span>}
      {editor && <span className="editing">✎ {editor.name} is editing</span>}
    </>
  );
}

function CardItem({ card, editor, disabled, open }: { card: Card; editor?: PresenceUser; disabled: boolean; open(): void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: card.id, disabled });
  return (
    <li
      ref={setNodeRef}
      className={`card${isDragging ? ' ghost' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter') open(); else listeners?.onKeyDown?.(e); }}
    >
      <CardBody card={card} editor={editor} />
    </li>
  );
}

interface ColumnProps {
  column: Column;
  cards: Card[];
  index: number;
  count: number;
  canEdit: boolean;
  editing: Record<string, PresenceUser>;
  openCard(id: string): void;
  addCard(title: string): Promise<unknown>;
  rename(title: string): Promise<unknown>;
  move(dir: -1 | 1): void;
  remove(): void;
}

function ColumnView({ column, cards, index, count, canEdit, editing, openCard, addCard, rename, move, remove }: ColumnProps) {
  const { setNodeRef } = useDroppable({ id: COL + column.id });
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(column.title);
  useEffect(() => setName(column.title), [column.title]);

  async function submitCard(e: FormEvent) {
    e.preventDefault();
    const title = text.trim();
    if (!title) return;
    setText('');
    await addCard(title);
  }
  function commitName() {
    setRenaming(false);
    const t = name.trim();
    if (t && t !== column.title) void rename(t);
    else setName(column.title);
  }

  return (
    <section className="column" aria-label={column.title}>
      <header className="col-head">
        {renaming ? (
          <input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={commitName}
            onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') commitName(); if (e.key === 'Escape') { setName(column.title); setRenaming(false); } }} aria-label="Column name" />
        ) : (
          <h3 onClick={() => canEdit && setRenaming(true)} title={canEdit ? 'Click to rename' : undefined}>{column.title}</h3>
        )}
        <span className="count">{cards.length}</span>
        {canEdit && (
          <span className="col-tools">
            <button className="icon" disabled={index === 0} onClick={() => move(-1)} aria-label="Move column left">‹</button>
            <button className="icon" disabled={index === count - 1} onClick={() => move(1)} aria-label="Move column right">›</button>
            <button className="icon" onClick={remove} aria-label="Delete column">✕</button>
          </span>
        )}
      </header>
      <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <ul className="cards" ref={setNodeRef}>
          {cards.map((c) => <CardItem key={c.id} card={c} editor={editing[c.id]} disabled={!canEdit} open={() => openCard(c.id)} />)}
        </ul>
      </SortableContext>
      {canEdit && (adding ? (
        <form onSubmit={submitCard} className="add-card">
          <textarea autoFocus rows={2} value={text} maxLength={200} placeholder="What needs to be done?" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submitCard(e); } if (e.key === 'Escape') { setAdding(false); setText(''); } }} />
          <div className="row"><button className="btn primary" disabled={!text.trim()}>Add card</button><button type="button" className="btn" onClick={() => { setAdding(false); setText(''); }}>Done</button></div>
        </form>
      ) : (
        <button className="add-btn" onClick={() => setAdding(true)}>+ Add a card</button>
      ))}
    </section>
  );
}

export function BoardView({ boardId }: { boardId: string }) {
  const { ready, token, api } = useRequireAuth();
  const [state, dispatch] = useReducer(reducer, null as State);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [editing, setEditing] = useState<Record<string, PresenceUser>>({});
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [changes, setChanges] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [newColumn, setNewColumn] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      dispatch({ type: 'loaded', board: await api<Board>(`/boards/${boardId}`) });
      setError('');
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401) setError(e.status === 404 ? 'This board does not exist, or you are not a member.' : e.message);
    }
  }, [api, boardId]);

  useEffect(() => {
    if (token) void load();
  }, [token, load]);

  const { status, sendEditing } = useBoardSocket(boardId, token, {
    onEvent: (event) => { dispatch({ type: 'event', event }); setChanges((n) => n + 1); },
    onPresence: (users) => {
      setPresence(users);
      setEditing((prev) => Object.fromEntries(Object.entries(prev).filter(([, u]) => users.some((p) => p.id === u.id))));
    },
    onEditing: ({ cardId, editing: on, user }) =>
      setEditing((prev) => { const next = { ...prev }; if (on) next[cardId] = user; else delete next[cardId]; return next; }),
    onResync: () => void load(),
  });

  const myRole = state?.myRole;
  const canEdit = myRole === 'OWNER' || myRole === 'EDITOR';
  const cardsById = useMemo(() => new Map(state?.columns.flatMap((c) => c.cards).map((c) => [c.id, c]) ?? []), [state]);
  const openCard = openCardId ? cardsById.get(openCardId) : undefined;

  useEffect(() => {
    if (openCardId && state && !openCard) { setOpenCardId(null); flash('That card was deleted.'); }
  }, [openCardId, openCard, state, flash]);

  useEffect(() => {
    if (!openCardId || !canEdit) return;
    sendEditing(openCardId, true);
    return () => { sendEditing(openCardId, false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCardId, canEdit]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const noSensors = useSensors();

  // ---- actions (each one: call the API, then apply the answer; other people's screens update via the socket)
  // Returns false when the request failed. A 409 also reloads the board so the user sees the newer version.
  const guard = useCallback(async (fn: () => Promise<void>, failure: string): Promise<boolean> => {
    try { await fn(); return true; } catch (e) {
      if (e instanceof ApiError && e.status === 409) { flash('Someone else changed this first. Showing the latest version.'); await load(); }
      else flash(e instanceof ApiError ? e.message : failure);
      return false;
    }
  }, [flash, load]);

  const addCard = (columnId: string, title: string) => guard(async () => {
    dispatch({ type: 'upsertCard', card: await api<Card>(`/columns/${columnId}/cards`, { method: 'POST', body: { title } }) });
  }, 'Could not add the card');

  const addColumn = (e: FormEvent) => {
    e.preventDefault();
    const title = newColumn.trim();
    if (!title) return;
    setNewColumn('');
    void guard(async () => {
      dispatch({ type: 'upsertColumn', column: await api<Column>(`/boards/${boardId}/columns`, { method: 'POST', body: { title } }) });
    }, 'Could not add the column');
  };

  const renameColumn = (col: Column, title: string) => guard(async () => {
    dispatch({ type: 'upsertColumn', column: await api<Column>(`/columns/${col.id}`, { method: 'PATCH', body: { title, expectedVersion: col.version } }) });
  }, 'Could not rename the column');

  const moveColumn = (col: Column, dir: -1 | 1) => {
    const cols = state!.columns;
    const i = cols.findIndex((c) => c.id === col.id);
    const body = dir === -1 ? { beforeId: cols[i - 1]?.id } : { afterId: cols[i + 1]?.id };
    void guard(async () => {
      dispatch({ type: 'upsertColumn', column: await api<Column>(`/columns/${col.id}/move`, { method: 'POST', body }) });
    }, 'Could not move the column');
  };

  const deleteColumn = (col: Column) => {
    if (!confirm(`Delete "${col.title}" and its ${col.cards.length} card(s)?`)) return;
    void guard(async () => {
      await api(`/columns/${col.id}`, { method: 'DELETE' });
      dispatch({ type: 'event', event: { boardId, type: 'column.deleted', actorId: '', data: { id: col.id }, at: '' } });
    }, 'Could not delete the column');
  };

  const saveCard = async (id: string, patch: { title: string; description: string; expectedVersion: number }) => {
    const card = await api<Card>(`/cards/${id}`, { method: 'PATCH', body: patch });
    dispatch({ type: 'upsertCard', card });
    return card;
  };
  const deleteCard = async (card: Card) => {
    await api(`/cards/${card.id}`, { method: 'DELETE' });
    dispatch({ type: 'event', event: { boardId, type: 'card.deleted', actorId: '', data: { id: card.id, columnId: card.columnId }, at: '' } });
  };
  const addMember = async (email: string, role: 'EDITOR' | 'VIEWER') => {
    const member = await api<Member>(`/boards/${boardId}/members`, { method: 'POST', body: { email, role } });
    dispatch({ type: 'event', event: { boardId, type: 'member.added', actorId: '', data: member, at: '' } });
  };
  const loadActivity = useCallback(() => api<ActivityItem[]>(`/boards/${boardId}/activity?limit=60`), [api, boardId]);

  // ---- drag and drop
  const containerOf = (id: string, d: Draft) => (id.startsWith(COL) ? id.slice(COL.length) : Object.keys(d).find((k) => d[k].includes(id)));

  function onDragStart(e: DragStartEvent) {
    if (!state) return;
    setActiveId(String(e.active.id));
    setDraft(Object.fromEntries(state.columns.map((c) => [c.id, c.cards.map((k) => k.id)])));
  }

  function onDragOver({ active, over }: DragOverEvent) {
    if (!over || !draft) return;
    const activeKey = String(active.id);
    const overKey = String(over.id);
    const from = containerOf(activeKey, draft);
    const to = containerOf(overKey, draft);
    if (!from || !to || from === to) return;
    const target = draft[to];
    const overIndex = overKey.startsWith(COL) ? target.length : target.indexOf(overKey);
    const below = !overKey.startsWith(COL) && active.rect.current.translated && active.rect.current.translated.top > over.rect.top + over.rect.height / 2;
    const at = overIndex < 0 ? target.length : overIndex + (below ? 1 : 0);
    setDraft({ ...draft, [from]: draft[from].filter((i) => i !== activeKey), [to]: [...target.slice(0, at), activeKey, ...target.slice(at)] });
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const d = draft;
    setDraft(null);
    setActiveId(null);
    if (!d || !state) return;
    const cardId = String(active.id);
    const column = containerOf(cardId, d);
    if (!column) return;
    let ids = d[column];
    if (over && !String(over.id).startsWith(COL) && containerOf(String(over.id), d) === column) {
      ids = arrayMove(ids, ids.indexOf(cardId), ids.indexOf(String(over.id)));
    }
    const original = state.columns.find((c) => c.cards.some((k) => k.id === cardId));
    if (original?.id === column && original.cards.findIndex((k) => k.id === cardId) === ids.indexOf(cardId)) return; // dropped where it started

    const i = ids.indexOf(cardId);
    const prev = cardsById.get(ids[i - 1] ?? '');
    const next = cardsById.get(ids[i + 1] ?? '');
    try {
      // The same key the server will compute, so the card does not jump when the answer arrives.
      dispatch({ type: 'optimisticMove', cardId, columnId: column, position: keyBetween(prev?.position ?? null, next?.position ?? null) });
    } catch { /* neighbours share a position: wait for the server, which re-keys the column */ }
    void guard(async () => {
      const body = { columnId: column, ...(prev ? { afterId: prev.id } : next ? { beforeId: next.id } : {}) };
      dispatch({ type: 'upsertCard', card: await api<Card>(`/cards/${cardId}/move`, { method: 'POST', body }) });
    }, 'Could not move the card').then((ok) => { if (!ok) void load(); }); // undo the optimistic move
  }

  // ---- render
  if (!ready || !token) return null;
  if (error) return (<main className="page"><p className="error" role="alert">{error}</p><Link href="/boards" className="btn">Back to boards</Link></main>);
  if (!state) return <main className="page"><p className="muted">Loading board…</p></main>;

  const visibleCards = (col: Column) => (draft ? (draft[col.id] ?? []).map((id) => cardsById.get(id)).filter((c): c is Card => !!c) : col.cards);
  const activeCard = activeId ? cardsById.get(activeId) : undefined;
  const live = { live: 'Live', connecting: 'Connecting…', offline: 'Offline. Reconnecting…' }[status];

  return (
    <div className="board-shell">
      <header className="topbar">
        <Link href="/boards" className="back" aria-label="All boards">←</Link>
        <h1 className="board-title">{state.title}</h1>
        <span className={`pill ${status}`} role="status"><i />{live}</span>
        <span className="spacer" />
        <div className="presence" aria-label="People viewing this board">{presence.map((u) => <Avatar key={u.id} user={u} />)}</div>
        <button className="btn" onClick={() => setShowShare(true)}>Share</button>
        <button className="btn" onClick={() => setShowActivity((v) => !v)} aria-pressed={showActivity}>Activity</button>
      </header>
      {!canEdit && <p className="banner">You can view this board but not change it.</p>}
      <div className="board-body">
        <DndContext sensors={canEdit ? sensors : noSensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { setDraft(null); setActiveId(null); }}>
          <div className="columns">
            {state.columns.map((col, i) => (
              <ColumnView key={col.id} column={col} cards={visibleCards(col)} index={i} count={state.columns.length} canEdit={canEdit} editing={editing}
                openCard={setOpenCardId} addCard={(t) => addCard(col.id, t)} rename={(t) => renameColumn(col, t)} move={(d) => moveColumn(col, d)} remove={() => deleteColumn(col)} />
            ))}
            {canEdit && (
              <form className="new-column" onSubmit={addColumn}>
                <input value={newColumn} onChange={(e) => setNewColumn(e.target.value)} placeholder="+ Add a column" maxLength={60} aria-label="New column name" />
              </form>
            )}
          </div>
          <DragOverlay>{activeCard ? <div className="card overlay"><CardBody card={activeCard} /></div> : null}</DragOverlay>
        </DndContext>
        {showActivity && <ActivityPanel board={state} refreshKey={changes} load={loadActivity} close={() => setShowActivity(false)} />}
      </div>

      {openCard && <CardModal key={openCard.id} card={openCard} canEdit={canEdit} save={(p) => saveCard(openCard.id, p)} remove={() => deleteCard(openCard)} close={() => setOpenCardId(null)} />}
      {showShare && <ShareDialog members={state.members} isOwner={myRole === 'OWNER'} add={addMember} close={() => setShowShare(false)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
