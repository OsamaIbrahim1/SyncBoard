# SyncBoard web

Next.js 15 (App Router) + TypeScript. Talks to the SyncBoard API over REST and Socket.IO.

## Run

The API must be running first (default http://localhost:3000, with `CORS_ORIGINS=http://localhost:3001` in its `.env`).

```cmd
cd web
copy .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3001. Sign in as `ana@syncboard.dev` (seeded) in one browser and `bob@syncboard.dev` in a private window, open the same board in both, and drag a card in one.

| Command | What it does |
|---|---|
| `npm run dev` | dev server on port 3001 |
| `npm run build` / `npm start` | production build and server |
| `npm run typecheck` | TypeScript check |
| `npm test` | the board-state tests |

## How it works

* `lib/board-state.ts`: a pure reducer. Every change (your own, or an event pushed by the server) goes through it. Anything with a `version` is applied only if newer than what is held, so duplicate and late events do nothing. Lists are sorted by `(position, id)`.
* `lib/fractional-index.ts`: identical copy of the API's. When you drop a card, the browser computes the same key the server will, so the card stays where you dropped it while the request is in flight; if the request fails, the board is reloaded.
* `lib/use-board-socket.ts`: connects to `/sync`, joins the board, reports presence and "someone is editing" hints, and reloads the board after a reconnect (missed events are not replayed).
* `components/CardModal.tsx`: saves with `expectedVersion`. On `409` it shows the other person's version and lets you pick "Use theirs" or "Keep mine and save".
* Viewers get a read-only board: no drag, no add buttons, disabled fields. The API enforces the same rule, the UI just does not offer what would be refused.

## Deploy

Set `NEXT_PUBLIC_API_URL` to the deployed API URL on Vercel, and add the Vercel URL to the API's `CORS_ORIGINS`.

## Known limits (week 3)

* Columns are reordered with the ‹ › buttons, not by dragging.
* The access token is kept in `localStorage` (simple, but readable by any script on the page) and lasts one hour; then you sign in again.
