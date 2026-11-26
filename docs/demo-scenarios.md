# Demo scenarios

Run the server and the app (see the README), sign in as **Alice**, then follow one of these. Every
scenario uses the **Sync** tab's _Demo tools_ so nothing requires a second phone.

All screenshots below are real captures of the web build talking to the real server (the
automated run is described at the end).

## 1. Work offline

1. Open **Sync** and switch on **Simulate offline**. The banner turns amber: _Offline_.
2. Add a transaction ("Pharmacy run", 23.40, Health). It appears immediately with a **Not synced** badge.
3. Open it, edit the title, then delete an existing transaction.
4. Return to **Sync**: the queue shows what is waiting. The "edit" of an unsent create was folded
   into the create, so two changes are queued, not three.

![Offline banner](screenshots/04-offline.png)
![New transaction form](screenshots/05-new-form.png)
![Pending detail](screenshots/06-detail-pending.png)
![Queue while offline](screenshots/07-sync-queue-offline.png)

## 2. Come back online

Switch **Simulate offline** off. The banner shows _Syncing_, then _Sync completed_, and the queue
empties. The badges disappear and the detail screen shows a server version.

![Synced](screenshots/08-synced.png)

## 3. Survive a server outage

1. Tap **Make the server fail the next 3 requests**.
2. Add a transaction. The first attempt fails and the banner reads _Sync failed … Retrying in Ns_.
3. The delay doubles with jitter on each failure. Nothing is lost; the transaction stays local.
4. When the server recovers, the next retry succeeds. **Sync now** skips the wait.

![Retrying](screenshots/09-sync-failed-retrying.png)
![Recovered](screenshots/10-recovered.png)

## 4. See a conflict

1. Choose a transaction in the demo tools and press **Edit "…" on another device**. The server now
   has a newer version.
2. Edit the same field on this device while offline, then go online.
3. The server keeps its own value. **Conflicts and activity** records what happened and why.

![Conflict setup](screenshots/11-conflict-setup.png)
![Conflict resolved](screenshots/12-conflict-resolved.png)

## 5. Restart with pending changes

Create something offline, force-quit the app (or reload the web tab) and reopen it. The queue is
still there and is sent when you are online. This is covered by
`packages/core/src/__tests__/engine.test.ts` and `apps/server/src/__tests__/sync-integration.test.ts`.

## Automated run

The scenario above is scripted with Playwright against the web build and the real server (create,
edit and delete offline, an outage with back-off, a conflict). The script is not part of the
repository's CI because it needs a browser download; the same behaviors are covered by the Jest
suites listed in the README.
