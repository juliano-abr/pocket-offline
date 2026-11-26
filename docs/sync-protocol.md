# Sync protocol

Two endpoints, both authenticated with `Authorization: Bearer <token>`. All bodies are validated
with the Zod schemas in `packages/shared/src/schemas.ts`, which both the app and the server import.

## `POST /sync/push`

```jsonc
{
  "deviceId": "device-3f9a1c2e",
  "operations": [
    {
      "opId": "…uuid…",
      "kind": "create",
      "recordId": "…uuid…",
      "fields": {/* all fields */},
      "clientTimestamp": "…",
    },
    {
      "opId": "…",
      "kind": "update",
      "recordId": "…",
      "baseVersion": 3,
      "changes": { "title": "New" },
      "clientTimestamp": "…",
    },
    {
      "opId": "…",
      "kind": "delete",
      "recordId": "…",
      "baseVersion": 3,
      "clientTimestamp": "…",
    },
  ],
}
```

At most 50 operations per request, applied in order. The response has one result per operation, in
the same order:

```jsonc
{
  "results": [
    {
      "opId": "…",
      "status": "applied", // applied | merged | conflict | rejected
      "duplicate": false, // true when this opId had already been processed
      "record": {/* server record incl. version, or null */},
      "conflicts": [{ "field": "title", "clientValue": "A", "serverValue": "B" }],
      "reason": null, // deleted-remotely | edited-remotely | already-exists | not-found | invalid
    },
  ],
}
```

| Status     | Meaning                                                                   | What the client does                                                                                                   |
| ---------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `applied`  | Applied exactly as sent.                                                  | Adopt `record.version`, drop the operation.                                                                            |
| `merged`   | Non-conflicting fields applied; conflicting fields kept the server value. | Adopt the server record, log a conflict event.                                                                         |
| `conflict` | Nothing applied. `reason` says why.                                       | Adopt the server record (restoring a refused delete), or drop the local copy if it was deleted remotely. Log an event. |
| `rejected` | The operation was invalid.                                                | Drop the local copy and log a "discarded" event.                                                                       |

## `GET /sync/pull?cursor=<seq>`

```jsonc
{
  "changes": [
    {
      "id": "…",
      "title": "…",
      "version": 7,
      "seq": 42,
      "deletedAt": null /* … all fields */,
    },
  ],
  "cursor": 42,
  "hasMore": false,
}
```

The cursor is a server-wide monotonically increasing `seq`. Deletes come back as tombstones so a
device that was offline learns about them. The client stores `cursor` only after the page has been
applied, so an interrupted pull is simply repeated.

## Idempotency

Every operation has a client-generated `opId` that is stored in the outbox **before** the first
attempt and reused on every retry. The server records the result of each `opId`; a repeated
`opId` returns the stored result with `duplicate: true` and changes nothing.

This covers the worst case for mobile networks: the server applied a batch, but the response was
lost. The client retries the same operations, the server answers from its stored results, and the
client converges without creating a second transaction.

## Other endpoints

| Route                     | Purpose                                               |
| ------------------------- | ----------------------------------------------------- |
| `GET /health`             | Liveness. Public.                                     |
| `POST /auth/login`        | `{ email, password }` → `{ token, user }`. Public.    |
| `GET /me`                 | The signed-in user.                                   |
| `POST /dev/remote-edit`   | Dev only. Edit a record as "another device".          |
| `POST /dev/remote-delete` | Dev only. Delete a record as "another device".        |
| `POST /dev/fail-next`     | Dev only. Make the next N sync requests answer `503`. |

## Error handling summary

| Situation                      | Client behavior                                                            |
| ------------------------------ | -------------------------------------------------------------------------- |
| No connection / DNS / timeout  | `NetworkError`: back off and retry, banner shows "Sync failed" + countdown |
| `5xx`, `408`, `429`            | Retryable, same as above                                                   |
| Other `4xx`                    | Park the batch as `failed`, show "Needs attention", offer **Retry failed** |
| `401`                          | Stop, clear the session, return to sign-in                                 |
| Response does not match schema | `ProtocolError`, retried with back-off like a network failure              |
