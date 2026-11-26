# Technical decisions

Short records of the choices that shaped the project and what they cost.

## Local database is the source of truth for the UI

**Decision:** screens read SQLite; the network is never on the render path.
**Why:** it is the only design where "offline" is not a special case. Create, edit and delete behave
the same with or without a connection.
**Cost:** the app needs a sync protocol, conflict rules and a recovery story. That is the point of
this project.

## SQLite on both sides, behind a tiny `SqlExecutor`

**Decision:** the core talks to a three-method interface; `expo-sqlite` and `better-sqlite3`
implement it.
**Why:** the same migrations and queries run in the app and under Jest, so the sync tests exercise
real SQL instead of mocks. The executor serializes work through a promise queue and wraps
transactions in `BEGIN IMMEDIATE`, which avoids interleaving from concurrent async callers.
**Cost:** no ORM conveniences; SQL is written by hand.

## Operation log (outbox) instead of "dirty flags"

**Decision:** every change is an operation with a stable `opId`, stored in a persistent queue.
**Why:** it gives idempotent retries, ordering, per-operation error state, and a visible queue.
**Cost:** coalescing rules are needed to keep the queue small, and they are only allowed for
operations that were never attempted.

## Server-arbitrated, field-level conflicts

**Decision:** versions per record and per field; the server wins on the same field; stale deletes are
refused. See [conflict-resolution.md](conflict-resolution.md).
**Why:** client clocks are unreliable. Field-level merging avoids most conflicts without any UI.
**Cost:** a losing edit is dropped (but reported).

## Money as integer cents

**Decision:** `amountCents: number` everywhere, formatted with `Intl.NumberFormat`.
**Why:** no rounding surprises, and totals are exact sums.

## Equal-jitter exponential back-off, persisted

**Decision:** delay = half fixed + half random, doubling from 1 s up to 60 s, stored in
`next_attempt_at`.
**Why:** the fixed half guarantees progress, the random half avoids a thundering herd. Persisting it
means a restart neither hammers a struggling server nor waits longer than needed.

## 4xx are dead letters, not infinite retries

**Decision:** non-retryable responses mark the batch `failed`, log an event, and let the rest of the
queue continue.
**Why:** retrying a request that can never succeed blocks everything behind it.

## TanStack Query over local data

**Decision:** keep TanStack Query for loading and cache state, but with `staleTime: Infinity` and
explicit invalidation keyed by `["local", …]`.
**Why:** it gives loading states, dedupe and a predictable invalidation API without inventing a
store. Zustand holds only UI state (filters) and session status.

## Ports for time, network and randomness

**Decision:** inject `now`, `random`, timers and the network monitor.
**Why:** retry, back-off and reconnect behavior can be tested in milliseconds without sleeping.

## "Simulate offline" is part of the app

**Decision:** the network monitor combines NetInfo with an in-app switch (Sync tab, Demo tools).
**Why:** reviewers can see offline behavior without toggling airplane mode, and the web build can
demonstrate it.

## Web as a first-class target for the demo

**Decision:** `expo-sqlite` runs on web (WASM) with the headers it needs, so the whole app can be
driven by Playwright and screenshotted without a simulator.
**Cost:** the web token store uses `localStorage`, which is weaker than SecureStore. Documented as a
limitation.

## Fastify + better-sqlite3 for the backend

**Decision:** a small, fast, typed server with an embedded database.
**Why:** zero infrastructure to run the demo; the same SQLite semantics as the client.
**Cost:** single-node only. A real deployment would use Postgres and a proper auth provider.
