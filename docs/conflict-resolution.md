# Conflict resolution

A conflict means two devices changed the same record before either heard about the other. The
rules below are implemented in `packages/shared/src/conflict.ts` (pure functions, unit tested) and
enforced by the server. They are also exercised end to end by `apps/server/src/__tests__/sync-integration.test.ts`
with two simulated devices and a real server.

## Principles

1. **The server decides, by arrival order.** Client clocks are never used to pick a winner.
2. **Merge when it is safe.** Edits to different fields never conflict.
3. **Never silently destroy newer data.** A stale delete is refused.
4. **Tell the user.** Every non-trivial outcome is stored as a `sync_event` and shown in the app.

## Versions

Each server record has a `version` that increases on every change, and each field remembers the
version at which it last changed (`fieldVersions`). A client operation carries `baseVersion`: the
version it last saw. A field is "changed after the client looked" when
`fieldVersions[field] > baseVersion`.

## Rules

### Update against update

| Situation                                                     | Result                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------ |
| Client changed fields nobody else touched since `baseVersion` | Applied (`applied`).                                   |
| Client and server changed **different** fields                | Both kept (`merged`, no conflict list entries).        |
| Both changed the **same** field to **different** values       | Server value wins; reported in `conflicts` (`merged`). |
| Both changed the same field to the **same** value             | No conflict.                                           |
| Client sent a field that equals the server's current value    | Ignored (not a change).                                |

### Update against delete

An update to a record that was deleted elsewhere is **discarded** (`conflict`, `deleted-remotely`).
The device removes its local copy and records a "Discarded" event.

### Delete against update

A delete is applied only if `record.version <= baseVersion`. If someone edited the record after the
client looked, the delete is **refused** (`conflict`, `edited-remotely`) and the device **restores**
the record with the server's data. A stale phone can never wipe out newer financial data.

### Delete against delete

A second delete counts as success (`already-deleted`). The end state is the same either way.

### Create

A `create` for an id the server already has is a `conflict` with reason `already-exists`; the
device adopts the server's record when it belongs to the same user and drops the local copy
otherwise. Replays of the _same operation_ never get here: they are answered from the stored result
(see idempotency in [sync-protocol.md](sync-protocol.md)). Ids are UUIDs generated on the device, so
a genuine collision is a bug.

## Client side effects

After a result arrives the engine:

1. Writes the server's record (version, fields) into the local row.
2. **Rebases** the remaining queued operations for that record onto the new version so they do not
   conflict with changes the server already accepted.
3. Writes a `sync_event` (`conflict`, `discarded`, `failed`) with a human summary, for example
   `"Coffee" was edited on another device. Your conflicting changes were not applied.`
4. Skips pulled rows that still have queued operations, so a pull cannot clobber unsent work.

## Test scenarios

| Scenario                                                  | Where tested                                                                        |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Edits to different fields merge                           | `sync-integration.test.ts` › merges edits to different fields without losing either |
| Same field: first arrival wins and the loser is told      | › on the same field the first change to reach the server wins and the loser is told |
| Edit of a record deleted elsewhere is discarded           | › discards an edit to a record that was deleted elsewhere                           |
| Delete racing an edit restores the record                 | › restores a record when a delete races with an edit made elsewhere                 |
| Deleting something already deleted                        | › treats deleting something already deleted as success                              |
| Pure resolution functions                                 | `packages/shared/src/__tests__/conflict.test.ts`                                    |
| Engine records the conflict and adopts the server version | `packages/core/src/__tests__/engine.test.ts` › records a conflict event …           |

## Trade-offs

- **Server wins** is simple and predictable, but a user's losing edit is dropped. The activity list
  shows what was lost so it can be re-entered. Keeping both versions for the user to choose between
  is on the roadmap.
- **Field-level** merging fits this data (a handful of independent fields). It would not be enough
  for free-form text that needs character-level merging.
