'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { Card } from '@/lib/types';

interface Props {
  card: Card;
  canEdit: boolean;
  save(patch: { title: string; description: string; expectedVersion: number }): Promise<Card>;
  remove(): Promise<void>;
  close(): void;
}

// The version we opened the card at is what we send back. If someone saved in between, the API answers 409
// with the card as it is now, and the user chooses instead of silently overwriting (or losing) work.
export function CardModal({ card, canEdit, save, remove, close }: Props) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const baseVersion = useRef(card.version);
  const [theirs, setTheirs] = useState<Card | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstField.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!title.trim()) return setError('The title cannot be empty');
    setBusy(true);
    setError('');
    try {
      await save({ title, description, expectedVersion: baseVersion.current });
      close();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.body.current) setTheirs(err.body.current as Card);
      else if (err instanceof ApiError && err.status === 404) {
        setError('This card was deleted by someone else.');
      } else setError(err instanceof ApiError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  function keepMine() {
    baseVersion.current = theirs!.version; // "I have seen their version and still want mine"
    setTheirs(null);
    void submit();
  }

  function useTheirs() {
    setTitle(theirs!.title);
    setDescription(theirs!.description);
    baseVersion.current = theirs!.version;
    setTheirs(null);
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Card details">
        <form onSubmit={submit}>
          <label>Title<input ref={firstField} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} disabled={!canEdit} /></label>
          <label>Description<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={7} maxLength={5000} disabled={!canEdit} placeholder={canEdit ? 'Add more detail…' : ''} /></label>

          {theirs && (
            <div className="conflict" role="alert">
              <strong>Someone saved this card while you were editing.</strong>
              <p className="muted">Their version:</p>
              <blockquote><b>{theirs.title}</b>{theirs.description && <><br />{theirs.description}</>}</blockquote>
              <div className="row">
                <button type="button" className="btn" onClick={useTheirs}>Use theirs</button>
                <button type="button" className="btn primary" onClick={keepMine}>Keep mine and save</button>
              </div>
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}

          <div className="row end">
            {canEdit && (
              <button type="button" className="btn danger" onClick={() => confirm('Delete this card?') && remove().then(close).catch((e: ApiError) => setError(e.message))}>Delete</button>
            )}
            <span className="spacer" />
            <button type="button" className="btn" onClick={close}>{canEdit ? 'Cancel' : 'Close'}</button>
            {canEdit && <button className="btn primary" disabled={busy || !!theirs}>{busy ? 'Saving…' : 'Save'}</button>}
          </div>
        </form>
      </div>
    </div>
  );
}
