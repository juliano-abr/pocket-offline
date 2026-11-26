# Architecture

Pocket Offline is a pnpm monorepo with one rule: **the app reads and writes the local database, and
only the sync engine talks to the server.** Nothing in the UI waits on a network request.

```
┌──────────────────────────── apps/mobile (Expo) ────────────────────────────┐
│  Expo Router screens ──► hooks (TanStack Query) ──► @pocket/core services   │
│        ▲                         │                          │               │
│        │                         ▼                          ▼               │
│  Zustand (filters,        invalidate ["local",…]     SQLite (expo-sqlite)   │
│  session)                        ▲                    transactions · outbox │
│                                  │                    meta · sync_events    │
│                         SyncEngine state ◄────── SyncEngine ──► RemoteApi   │
└──────────────────────────────────────────────────────────────┬─────────────┘
                                                               │ HTTPS/JSON
                                      ┌────────────────────────▼─────────────┐
                                      │ apps/server (Fastify + SQLite)        │
                                      │ auth · /sync/push · /sync/pull        │
                                      └───────────────────────────────────────┘
```

## Packages

| Package          | What it holds                                                                                                          | Depends on |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------- |
| `@pocket/shared` | Zod schemas for the wire protocol, money helpers, categories, and the pure conflict rules used by the server and tests | `zod`      |
| `@pocket/core`   | Local store, outbox, transaction service, sync engine, back-off, banner copy. No React, no Expo, no Node APIs          | shared     |
| `@pocket/server` | Fastify API, server-side store with per-field versions, demo seed, dev routes that simulate other devices              | shared     |
| `@pocket/mobile` | Expo app: screens, providers, platform adapters                                                                        | core       |

`@pocket/core` is where the hard parts live, so it is the part that is tested hardest, against a real
SQLite database (`better-sqlite3` in tests, `expo-sqlite` in the app).

## Ports and adapters

The core never imports a platform module. It declares small interfaces and the app (or a test)
provides them:

| Port             | Purpose                                                     | App adapter                         | Test adapter                      |
| ---------------- | ----------------------------------------------------------- | ----------------------------------- | --------------------------------- |
| `SqlExecutor`    | `run`, `all`, `transaction` (serialized, `BEGIN IMMEDIATE`) | `expo-sqlite`                       | `better-sqlite3`                  |
| `RemoteApi`      | `push(deviceId, ops)`, `pull(cursor)`                       | `HttpRemoteApi` (fetch)             | scripted fake, or the real server |
| `NetworkMonitor` | `isOnline()`, `subscribe()`                                 | NetInfo + "simulate offline" switch | `FakeNetwork`                     |
| `Timers`         | `setTimeout` / `clearTimeout`                               | system timers                       | `TestClock` (manual time)         |
| `now`, `random`  | Time and jitter                                             | `Date.now`, `Math.random`           | fixed values                      |

This is what makes the retry and back-off tests deterministic: time only moves when a test says so.

## Local data model

```
transactions(id, title, amount_cents, type, category, occurred_on, note,
             version, created_at, updated_at, deleted_at)
outbox(seq, op_id UNIQUE, kind, record_id, base_version, payload,
       client_timestamp, state, attempts, next_attempt_at, last_error)
meta(key, value)                -- device id, owner id, pull cursor, last sync time
sync_events(id, at, kind, record_id, summary, detail)   -- conflicts and discarded changes
```

- Money is stored as **integer cents**. Floating point never touches an amount.
- Deleting is a **tombstone** (`deleted_at`) until the server confirms it.
- `version` is the server version the device last saw (`0` means "never reached the server").
- A local write and its outbox entry are committed in **one SQLite transaction**, so the table and
  the queue can never disagree, even if the app is killed mid-write.
- Migrations run on start and are tracked with `PRAGMA user_version`.

## Write path

1. The form validates input (`parseForm` for amount text, the core's Zod schema for everything else).
2. `TransactionService.create | update | remove` opens one transaction: write the row, enqueue an
   operation, commit.
3. `onChange` nudges the engine. If online, a sync starts; if offline, nothing happens and the
   banner shows the pending count.

Unsent operations are **coalesced** to keep the queue small and the server history honest:

- `create` then `update` (never attempted) becomes one `create` with the final fields.
- `create` then `delete` (never attempted) removes both. The server never hears about the record.
- `update` then `delete` (never attempted) becomes a single `delete`.

Operations that have already been attempted are never rewritten, because the server may have
processed them and a retry must stay byte-for-byte identical (see idempotency in
[sync-protocol.md](sync-protocol.md)).

## Read path

Screens use TanStack Query with keys that all start with `["local", …]`. The query functions read
SQLite. Query data never goes stale on its own (`staleTime: Infinity`) because there is no remote
source to refetch from. Instead, queries are invalidated explicitly:

- after every local mutation, and
- whenever the engine's state signature changes (phase, pending count, failed count, last sync),
  via `useRefreshOnSync` mounted once in the signed-in layout.

## Sync engine

`SyncEngine` is a small state machine (`idle → syncing → completed | failed`, plus `connectivity`).

- **Triggers:** app start, local change, going online, manual "Sync now", back-off timer.
- **One run at a time.** Overlapping requests collapse into a single re-run.
- **Push** sends up to 50 ready operations in `seq` order, then applies each result, then rebases the
  remaining operations onto the new server versions.
- **Pull** fetches changes after a `seq` cursor until `hasMore` is false. Rows with queued local
  operations are skipped so a pull can never overwrite unsent work.
- **Failures:** network errors, 5xx, 408 and 429 are retried with equal-jitter exponential back-off
  (1 s base, 60 s cap), persisted in `outbox.next_attempt_at` so a restart does not reset it. Other
  4xx responses park the batch as `failed` (a dead letter) and record an event, and the rest of the
  queue keeps flowing. A 401 stops syncing and signs the user out.
- **Recovery:** `start()` re-queues operations left `inflight` by a crash, then syncs.

## Mobile structure

The app follows a feature-folder layout:

```
apps/mobile/src
├── app/            Expo Router routes only (thin; they render feature screens)
├── features/       auth · dashboard · transactions · sync
│   └── <feature>/  index.tsx · styles.ts · constants.ts · components/ · hooks/ · utils/ · __tests__/
├── components/     shared UI primitives (Button, Card, Chip, SyncBanner, …)
├── hooks/          data hooks over the local database
├── platform/       adapters: sqlite driver, token storage (.native/.web), network monitor, ids
├── providers/      app-provider (session + services lifecycle), query-provider
├── store/          Zustand: filters, session status
├── types/ utils/   shared types, formatting, theme
└── __tests__/      test harness (real SQLite + fake remote)
```

Platform differences use file suffixes (`token-storage.native.ts` uses SecureStore; the default file
uses `localStorage` for web).

## Server

Fastify with Zod-validated bodies, `better-sqlite3`, scrypt password hashes and opaque bearer
tokens. Each record keeps a global `version` and a **per-field version**, which is what makes
field-level merging possible. A `seq` counter orders every change for pull, and an
`processed_ops` table stores the result of every operation id so duplicates get the original
answer. See [conflict-resolution.md](conflict-resolution.md).

## Security notes

This is a demo backend. Demo users are seeded with a known password, tokens are opaque and stored
unhashed, and there is no rate limiting or HTTPS termination. The `dev/*` routes are disabled when
`NODE_ENV=production`. On the client, the session lives in SecureStore on native and
`localStorage` on web. There is no real banking integration and no real financial data.

## Known limitations

See the README's Known Limitations section. In short: native builds were not exercised on a device
in this repository's CI, there is no "discard failed change" action yet, and the first sign-in
needs a connection.
