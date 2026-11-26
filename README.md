# Pocket Offline

An offline-first personal finance app. Every change is saved on the device first, queued, and synced to a server when a connection is available, with idempotent retries and documented conflict rules.

> Demo project. No real banking, no real money, no real user data.

## Demo

Real captures from the web build talking to the real server. The full walkthrough, with the steps behind each screen, is in [docs/demo-scenarios.md](docs/demo-scenarios.md).

| Dashboard                                       | Offline with a queue                                   | Retrying after a server outage                            | Conflict recorded                                      |
| ----------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------ |
| ![Dashboard](docs/screenshots/02-dashboard.png) | ![Offline](docs/screenshots/07-sync-queue-offline.png) | ![Retrying](docs/screenshots/09-sync-failed-retrying.png) | ![Conflict](docs/screenshots/12-conflict-resolved.png) |

| Sign in                                 | Filters                                                    | New transaction                           | Pending on this device                            |
| --------------------------------------- | ---------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------- |
| ![Login](docs/screenshots/01-login.png) | ![Filtered](docs/screenshots/03-transactions-filtered.png) | ![Form](docs/screenshots/05-new-form.png) | ![Detail](docs/screenshots/06-detail-pending.png) |

## Features

**Money**

- Sign in with demo users (dev auth, no real accounts).
- Create, edit, delete, categorize and search transactions; filter by date range, type and category; detail screen.
- Dashboard: balance, this month's income and spending, spending by category, recent transactions.

**Offline and sync**

- Create, edit and delete with no connection. The UI reads a local SQLite database, so it never waits on the network.
- Persistent outbox that survives app restarts, with recovery of operations that were in flight when the app was killed.
- Retry with persisted exponential back-off and jitter; network detection; a manual "Sync now".
- Idempotent operations: a retry after a lost response never creates a duplicate.
- Field-level conflict resolution decided by the server, with every outcome explained in the app. See [docs/conflict-resolution.md](docs/conflict-resolution.md).
- Always-visible status: **Online**, **Offline**, **Syncing**, **Sync completed**, **Sync failed**, and **N changes pending**, plus **Needs attention** for changes the server refused.
- A "Simulate offline" switch and server fault injection in the app, so the behavior can be demonstrated without airplane mode or a second phone.

## Tech Stack

| Area       | Choice                                                            |
| ---------- | ----------------------------------------------------------------- |
| App        | React Native, Expo SDK 58, Expo Router, TypeScript (strict)       |
| Local DB   | SQLite (`expo-sqlite`; also runs on web)                          |
| State      | TanStack Query over local data, Zustand for UI state              |
| Validation | Zod, shared between app and server                                |
| Backend    | Node.js 22, Fastify, `better-sqlite3`, REST/JSON                  |
| Tests      | Jest 30, React Native Testing Library, `jest-expo`, `ts-jest`     |
| Tooling    | pnpm workspaces, ESLint 9 (flat config), Prettier, GitHub Actions |

## Architecture

The app reads and writes only the local database. A sync engine, living in a UI-free package, moves data between the database and the server.

```
Screens ─► hooks (TanStack Query) ─► @pocket/core ─► SQLite
                                          │
                                   SyncEngine ◄─► Fastify server
```

| Path              | Role                                                                               |
| ----------------- | ---------------------------------------------------------------------------------- |
| `packages/shared` | Zod wire schemas, money helpers, pure conflict rules                               |
| `packages/core`   | Local store, outbox, transaction service, sync engine. No React, Expo or Node APIs |
| `apps/server`     | Fastify API with per-field versions and operation de-duplication                   |
| `apps/mobile`     | Expo app                                                                           |

Time, randomness, network and SQL are injected, so retry and back-off tests run in milliseconds against real SQLite. Details: [docs/architecture.md](docs/architecture.md) and [docs/sync-protocol.md](docs/sync-protocol.md).

## Engineering Challenges

- **Never losing a write.** The row and its outbox entry are committed in one SQLite transaction. If the app dies between "saved" and "sent", the queue still knows.
- **Retries that are safe.** Every operation has a stable id stored before the first attempt. The server remembers the result of each id and answers repeats from memory, so "the server applied it but the response was lost" converges.
- **A queue that stays small.** Unsent `create` + `update` folds into one `create`; `create` + `delete` disappears; `update` + `delete` becomes one `delete`. Operations already attempted are never rewritten, to keep retries identical.
- **Concurrent edits.** Per-field versions let edits to different fields merge; the same field goes to the first change the server received; a stale delete is refused so newer data cannot be destroyed silently.
- **Not retrying forever.** Network errors, 5xx, 408 and 429 back off and retry. Other 4xx responses park the batch as a dead letter so the rest of the queue keeps moving. A 401 sends the user back to sign-in.
- **Pull without clobbering.** A pull skips any record that has unsent local changes.
- **Deterministic async tests.** A manual clock, a fake network and a scripted remote make "fails twice, then succeeds after 3 s" a fast, repeatable test.

## Technical Decisions

Short versions; the reasoning and costs are in [docs/decisions.md](docs/decisions.md).

- The local database is the UI's source of truth; the network is never on the render path.
- An operation log (outbox) instead of dirty flags: idempotency, ordering and a visible queue.
- The server arbitrates, by arrival order, never by client clocks.
- Money is integer cents.
- A tiny `SqlExecutor` port with `expo-sqlite` and `better-sqlite3` adapters, so tests run the real SQL.
- TanStack Query with `staleTime: Infinity` and explicit `["local", …]` invalidation.

## Getting Started

**Requirements:** Node 22 (see `.nvmrc`), pnpm 10 (`corepack enable`).

```bash
pnpm install

# 1. Start the sync server (http://127.0.0.1:4317, seeded with demo users)
pnpm --filter @pocket/server start

# 2. In another terminal, start the app
pnpm mobile:web       # browser, http://localhost:8417
pnpm mobile           # Expo dev server: press i / a, or scan the QR code in Expo Go
```

Demo accounts (password `demo1234`): `alice@example.com` has a month of sample transactions, `bob@example.com` starts empty.

**On a physical device or emulator,** the phone must reach the server:

```bash
HOST=0.0.0.0 pnpm --filter @pocket/server start
EXPO_PUBLIC_API_URL=http://<your-computer-lan-ip>:4317 pnpm mobile
```

By default the app uses the address Expo is served from (your computer's LAN address) and falls back to `http://10.0.2.2:4317` on the Android emulator.

### Configuration

| Variable              | Where  | Default              | Purpose                                                  |
| --------------------- | ------ | -------------------- | -------------------------------------------------------- |
| `EXPO_PUBLIC_API_URL` | app    | auto-detected        | Sync server base URL. See `apps/mobile/.env.example`     |
| `PORT`                | server | `4317`               | Listen port                                              |
| `HOST`                | server | `127.0.0.1`          | Listen address                                           |
| `DB_PATH`             | server | `./data/pocket.db`   | SQLite file                                              |
| `SEED_DEMO`           | server | `true`               | Create the demo users and sample data on first start     |
| `ENABLE_DEV_ROUTES`   | server | on unless production | `/dev/*` routes that simulate another device and outages |

There are no secrets in this repository. Demo credentials are public by design.

## Running Tests

```bash
pnpm test         # all packages: 140 tests
pnpm lint
pnpm typecheck
pnpm format:check
pnpm verify       # format + lint + typecheck + tests, the same as CI
```

| Suite             | Tests | What it proves                                                                                                                                                                    |
| ----------------- | ----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared` |    12 | Money parsing and formatting, pure conflict resolution                                                                                                                            |
| `packages/core`   |    36 | Outbox coalescing, offline create/update/delete, restart recovery, back-off, retry, 4xx dead letters, 401, network interruption, conflicts                                        |
| `apps/server`     |    36 | Store, auth, API validation, and two-device integration scenarios: merge, same-field race, delete races, duplicate requests, outage recovery                                      |
| `apps/mobile`     |    56 | Screens against real SQLite: login, list/filter/empty states, form validation, offline save, detail/delete, dashboard math, sync banner states, network monitor, session handling |

Also run in CI: `expo-doctor`, `expo install --check`, a production web export, and a server health check.

## Project Structure

```
.
├── apps
│   ├── mobile/src
│   │   ├── app/          Expo Router routes (thin)
│   │   ├── features/     auth · dashboard · transactions · sync (components, hooks, utils, __tests__)
│   │   ├── components/   shared UI primitives
│   │   ├── hooks/        local-data hooks
│   │   ├── platform/     sqlite, token storage (.native/.web), network monitor
│   │   ├── providers/    app (session + services) and query providers
│   │   ├── store/        Zustand stores
│   │   └── __tests__/    test harness
│   └── server/src        Fastify app, store, auth, seed, dev routes
├── packages
│   ├── core/src          db · domain · sync · testing
│   └── shared/src        schemas · money · conflict
├── docs                  architecture, protocol, conflicts, decisions, demo scenarios
└── .github/workflows     CI
```

## Roadmap

Not built yet, in rough priority order:

- Let users discard or edit a change the server refused ("Needs attention"), not only retry it.
- Keep both versions on a same-field conflict and let the user choose.
- Background sync (`expo-background-task`) so queued changes send while the app is closed.
- Proper auth: refresh tokens and sign-out that can also clear local data.
- Encrypt the local database (SQLCipher).
- Postgres-backed server and horizontal scaling.
- Attachments (receipts) with resumable uploads.
- Detox or Maestro end-to-end tests on devices in CI.

## Known Limitations

- **Native builds were not run on a device or simulator while building this.** The app was run and recorded on the web build, and its logic is covered by Jest. Run it on iOS and Android with Expo Go before relying on it there.
- The first sign-in needs a connection. After that the app works offline.
- Local data stays on the device after sign-out until a different account signs in (it is then wiped).
- Changes the server refused are parked as "Needs attention" and can only be retried, not discarded or edited.
- Same-field conflicts keep the server value; the losing value is shown in the activity list but cannot be restored with one tap.
- On web the session token is stored in `localStorage`.
- No background sync: queued changes send while the app is open.
- The server is a demo: opaque tokens, no rate limiting, no TLS, single node. The `/dev/*` routes are disabled in production.
- One currency (USD) and one locale (`en-US`).

## License

[MIT](LICENSE)
