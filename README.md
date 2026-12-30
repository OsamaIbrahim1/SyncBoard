# SyncBoard

A Kanban board where several people work at the same time. Cards, columns and who is online update
live for everyone, and two people editing the same card never silently overwrite each other.

> Status: **week 1 of 3**. The API and the realtime layer are done. The Next.js web app is next (week 2),
> then deployment and polish (week 3).

## What it demonstrates

| Problem | How it is solved | Where |
|---|---|---|
| Drag a card between two others without rewriting the list | Fractional indexing: one new string key per move, neighbours untouched | `api/src/common/fractional-index.ts` |
| Two people save the same card at once | Optimistic locking: version check and write in one `UPDATE`, `409` with the current copy | `api/src/boards/cards.service.ts` |
| Two people drag into the same gap | Same key can happen; ties are broken by id, and the list is re-keyed once if neighbours collide | `api/src/common/ordering.ts` |
| Everyone sees changes instantly | Service saves, then publishes an event; the Socket.IO gateway pushes it to the board's room | `api/src/events`, `api/src/realtime` |
| Who is online | Presence from the room's sockets, one entry per person even with several tabs | `api/src/realtime/sync.gateway.ts` |
| More than one server instance | Redis adapter shares rooms between instances (optional, `REDIS_URL`) | `api/src/realtime/redis-io.adapter.ts` |
| Permissions | OWNER / EDITOR / VIEWER on every endpoint and on `board:join`; non-members get 404 | `api/src/boards/access.service.ts` |

Stack: NestJS 11, PostgreSQL, Prisma, Socket.IO, JWT, argon2. Protocol details: [docs/realtime.md](docs/realtime.md).

## Run it locally (Windows, cmd)

You need Node 20+, Docker Desktop.

```cmd
docker compose up -d db
cd api
copy .env.example .env
```

Open `api\.env` and set `JWT_SECRET` to a long random value:

```cmd
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Also put any password (8+ characters) in `SEED_PASSWORD` if you want demo users. Then:

```cmd
npm install
npx prisma migrate dev --name init
npm run prisma:seed
npm run start:dev
```

* API docs and try-it-out: http://localhost:3000/docs
* Health: http://localhost:3000/health
* Demo users (after seeding): `ana@syncboard.dev` and `bob@syncboard.dev`, with the password you chose.

`prisma migrate dev` creates `api/prisma/migrations/`. Commit that folder: deployment applies it with `prisma migrate deploy`.

### Try the realtime part without the web app

1. In Swagger, log in as Ana and Bob in two different browser profiles (or one normal and one private window).
2. Open the browser console on any page and connect (use each user's token):

```js
// paste in the console, after loading socket.io from https://cdn.socket.io/4.8.1/socket.io.min.js
const s = io('http://localhost:3000/sync', { auth: { token: 'PASTE_ACCESS_TOKEN' } });
s.on('board:event', (e) => console.log(e.type, e.data));
s.on('presence', console.log);
s.on('sync:ready', () => s.emit('board:join', { boardId: 'PASTE_BOARD_ID' }, console.log));
```

3. Create, move and edit cards from the other user in Swagger and watch the events arrive.
4. Edit the same card from both with the same `expectedVersion`: the second one gets `409` with the current card.

## Tests

```cmd
cd api
npm test
```

31 tests: the app booting with all guards and validation, key ordering (including 2,000 random inserts), roles, the version-conflict path, and the gateway
with real sockets (bad token, non-members, event delivery per board, presence with two tabs, editing hints).
The service tests mock the database; a test against a real Postgres is planned for week 3.

## Decisions worth knowing

* **Writes go through REST, the socket only pushes.** One place checks token, role and version.
* **Access token only, no refresh token.** BookIt already shows refresh rotation; here the token lasts one hour and the socket reconnects with a new one.
* **Positions are strings** made of `0-9a-z`, so database sorting and code sorting agree.
* **Events are not replayed.** After a reconnect the client reloads the board once.
* **Adding a member by email tells the owner if the email has no account.** That reveals which emails are registered; fine for a team tool, worth changing for a public one.
