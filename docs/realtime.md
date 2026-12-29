# Realtime protocol

Reads and writes use REST (`/docs` shows every endpoint). The socket only **pushes**: it tells every
open browser what changed, right after the change is saved.

Why writes are not sent over the socket: REST already checks the token, the role and the version in one
place, and returns a clear status code (`403`, `404`, `409`). A second write path would need all of that again.

## Connect

```js
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000/sync', { auth: { token: accessToken } });
socket.on('sync:ready', ({ user }) => { /* connected as user */ });
socket.on('sync:error', ({ code }) => { /* UNAUTHORIZED: log in again */ });
```

The connection closes when the access token expires. Reconnect with a fresh token.

## Client → server

| Event | Payload | Ack |
|---|---|---|
| `board:join` | `{ boardId }` | `{ ok: true, presence: [{id, name}] }` or `{ ok: false, error }`. Non-members get `Board not found`. |
| `board:leave` | `{ boardId }` | `{ ok: true }` |
| `card:editing` | `{ boardId, cardId, editing: boolean }` | none. Relayed to the others in the room, not stored. |

## Server → client

| Event | Payload |
|---|---|
| `board:event` | `{ boardId, type, actorId, data, at }`, see types below |
| `presence` | `{ boardId, users: [{id, name}] }`: everyone in the room now (one entry per person, even with several tabs) |
| `card:editing` | `{ cardId, editing, user }` |

### `board:event` types

| `type` | `data` |
|---|---|
| `card.created` / `card.updated` | the full card |
| `card.moved` | the full card plus `fromColumnId` |
| `card.deleted` | `{ id, columnId }` |
| `column.created` | the column with `cards: []` |
| `column.updated` / `column.moved` | the full column |
| `column.deleted` | `{ id }`. Its cards are gone too. |
| `positions.rebalanced` | `{ kind: 'card' \| 'column', parentId, items: [{id, position}] }`. Rare: apply the new positions. |
| `member.added` | `{ userId, name, role }` |

## Applying events on the client

* Every card and column has a `version` that goes up by one on each change. If an event arrives with a
  version lower than or equal to what you hold, ignore it. That makes duplicates and late events harmless.
* You also receive the events caused by your own requests. Applying them again is safe for the same reason.
* After a reconnect, call `GET /boards/:id` once to resync: events sent while you were offline are not replayed.
* Show the list sorted by `position`, then `id`. Same rule on every client, so everyone sees the same order.

## Conflicts

`PATCH /cards/:id` needs `expectedVersion`. If someone saved first, the API answers **409** with
`{ message, current }`. `current` is the card as it is now, so the UI can show it next to the user's
unsaved text and let them choose. Moves can send `expectedVersion` too; without it the last move wins.
