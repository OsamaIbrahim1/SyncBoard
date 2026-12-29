'use client';

import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { API_URL } from './api';
import { BoardEvent, PresenceUser } from './types';

export type ConnectionStatus = 'connecting' | 'live' | 'offline';

interface Handlers {
  onEvent(e: BoardEvent): void;
  onPresence(users: PresenceUser[]): void;
  onEditing(hint: { cardId: string; editing: boolean; user: PresenceUser }): void;
  /** Called after a reconnect: events sent while offline are not replayed, so reload the board. */
  onResync(): void;
}

export function useBoardSocket(boardId: string, token: string | null, handlers: Handlers) {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const socketRef = useRef<ReturnType<typeof io> | null>(null);
  const h = useRef(handlers);
  h.current = handlers;

  useEffect(() => {
    if (!token) return;
    const socket = io(`${API_URL}/sync`, { auth: { token }, transports: ['websocket'] });
    socketRef.current = socket;
    let wasConnected = false;

    socket.on('sync:ready', () => {
      socket.emit('board:join', { boardId }, (ack: { ok: boolean; presence?: PresenceUser[] }) => {
        if (!ack?.ok) return setStatus('offline');
        setStatus('live');
        if (ack.presence) h.current.onPresence(ack.presence);
        if (wasConnected) h.current.onResync();
        wasConnected = true;
      });
    });
    socket.on('sync:error', () => setStatus('offline'));
    socket.on('connect_error', () => setStatus('offline'));
    socket.on('disconnect', () => setStatus('offline'));
    socket.io.on('reconnect_attempt', () => setStatus('connecting'));
    socket.on('board:event', (e: BoardEvent) => h.current.onEvent(e));
    socket.on('presence', (p: { boardId: string; users: PresenceUser[] }) => p.boardId === boardId && h.current.onPresence(p.users));
    socket.on('card:editing', (hint) => h.current.onEditing(hint));

    return () => {
      socket.emit('board:leave', { boardId });
      socket.close();
      socketRef.current = null;
    };
  }, [boardId, token]);

  const sendEditing = (cardId: string, editing: boolean) => socketRef.current?.emit('card:editing', { boardId, cardId, editing });
  return { status, sendEditing };
}
