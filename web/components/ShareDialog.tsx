'use client';

import { FormEvent, useState } from 'react';
import { ApiError } from '@/lib/api';
import { Member } from '@/lib/types';

interface Props {
  members: Member[];
  isOwner: boolean;
  add(email: string, role: 'EDITOR' | 'VIEWER'): Promise<void>;
  close(): void;
}

export function ShareDialog({ members, isOwner, add, close }: Props) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await add(email, role);
      setMsg({ ok: true, text: `Added ${email}` });
      setEmail('');
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Could not add this person' });
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Share board">
        <h3>People on this board</h3>
        <ul className="members">
          {members.map((m) => (
            <li key={m.userId}><span>{m.name}</span><span className="badge">{m.role.toLowerCase()}</span></li>
          ))}
        </ul>
        {isOwner ? (
          <form className="inline" onSubmit={submit}>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their email (they need an account)" required aria-label="Email" />
            <select value={role} onChange={(e) => setRole(e.target.value as 'EDITOR' | 'VIEWER')} aria-label="Role">
              <option value="EDITOR">Can edit</option>
              <option value="VIEWER">Can view</option>
            </select>
            <button className="btn primary">Add</button>
          </form>
        ) : (
          <p className="muted">Only the owner can add people.</p>
        )}
        {msg && <p className={msg.ok ? 'ok' : 'error'} role="status">{msg.text}</p>}
        <div className="row end"><button className="btn" onClick={close}>Close</button></div>
      </div>
    </div>
  );
}
