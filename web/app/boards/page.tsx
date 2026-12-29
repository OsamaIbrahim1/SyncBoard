'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { useRequireAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { Board, BoardSummary } from '@/lib/types';

export default function BoardsPage() {
  const { ready, token, user, api, logout } = useRequireAuth();
  const router = useRouter();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    api<BoardSummary[]>('/boards').then(setBoards).catch((e: ApiError) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      const board = await api<Board>('/boards', { method: 'POST', body: { title } });
      router.push(`/boards/${board.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the board');
    }
  }

  if (!ready || !token) return null;
  return (
    <>
      <header className="topbar">
        <strong className="brand">SyncBoard</strong>
        <span className="spacer" />
        <span className="muted">{user?.name}</span>
        <button className="btn" onClick={logout}>Sign out</button>
      </header>
      <main className="page">
        <h2>Your boards</h2>
        <form className="inline" onSubmit={create}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New board name" maxLength={100} aria-label="New board name" />
          <button className="btn primary" disabled={!title.trim()}>Create board</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        {boards === null && !error && <p className="muted">Loading…</p>}
        {boards?.length === 0 && <p className="muted">No boards yet. Create one above, or ask a teammate to add you to theirs.</p>}
        <ul className="board-list">
          {boards?.map((b) => (
            <li key={b.id}>
              <Link href={`/boards/${b.id}`}>
                <span>{b.title}</span>
                <span className="badge">{b.role.toLowerCase()}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
