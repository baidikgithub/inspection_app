# Offline-capable Field Inspection App

Field staff inspect sites where the connection is unreliable. This app keeps working with no network: it stores data on the device, shows clearly when it is offline, queues every change, and syncs safely when the connection returns, with no duplicates, no lost updates and visible conflict handling.

**Stack:** React 19 + TypeScript + Dexie (IndexedDB) · FastAPI + SQLAlchemy + PostgreSQL (Neon), or SQLite locally · Vitest + pytest

---

## 1. Run it

**Backend** (Python 3.11+)

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
python -m pip install -r requirements.txt
copy .env.example .env            # then put your database URL in .env
python -m uvicorn app.main:app --reload   # http://localhost:8000  (API docs: /docs)
```

**Database.** Set `DATABASE_URL` in `backend/.env`. The standard Postgres URL from the Neon console works as-is (`postgresql://…?sslmode=require&channel_binding=require`). Tables are created on first start. Without `DATABASE_URL`, a local SQLite file is used. `.env` is git-ignored, so credentials never reach the repo.

**Frontend** (Node 20+)

```bash
cd frontend
npm install
npm run dev                       # http://localhost:5173
```

Set `VITE_API_URL` if the API is not at `http://localhost:8000`.

To try the full offline experience, including reopening the app with no network, use a production build, which registers the service worker: `npm run build && npm run preview`.

**Tests**

```bash
cd backend  && python -m pytest -q          # 24 tests (in-memory SQLite, never touches your real database)
cd frontend && npm test           # 33 tests (in-memory fake API)

# End-to-end: real sync engine -> running backend -> real database (cleans up after itself)
cd frontend; $env:INTEGRATION_API_URL="http://localhost:8000"; npm run test:e2e   # 3 tests (PowerShell)
```

---

### Deploy to Vercel (backend and frontend as two projects)

Both projects come from the same GitHub repo, each with its own **Root Directory**.

| Project | Root Directory | Config | Environment variables |
|---|---|---|---|
| Backend (FastAPI) | `backend` | [backend/vercel.json](backend/vercel.json) builds [backend/vercel_app.py](backend/vercel_app.py) as a Python function; packages from `backend/requirements.txt` | `DATABASE_URL` (Neon URL), `CORS_ORIGINS` (frontend URL); optional `CORS_ORIGIN_REGEX`, `ENABLE_DEBUG_ENDPOINTS=0` |
| Frontend (React) | `frontend` | [frontend/vercel.json](frontend/vercel.json): Vite build to `dist` | `VITE_API_URL` (backend URL) |

1. **Backend:** import the repo on vercel.com, set Root Directory to `backend` and Framework Preset to **Other**, add `DATABASE_URL`, and deploy. Check `https://<backend>.vercel.app/health`.
2. **Frontend:** import the same repo again as a second project, set Root Directory to `frontend` (the Vite preset is detected), add `VITE_API_URL=https://<backend>.vercel.app`, and deploy.
3. **Connect them:** in the backend project, add `CORS_ORIGINS=https://<frontend>.vercel.app` and redeploy the backend.

Notes:
- The frontend build stops with a clear error if `VITE_API_URL` is missing, so it never ships an app that calls `localhost`.
- `CORS_ORIGINS` tolerates spaces and trailing slashes. To also allow preview deployments, set `CORS_ORIGIN_REGEX`, e.g. `https://inspection-app-.*\.vercel\.app`.
- The backend function runs in `iad1` (US East), close to Neon in `us-east-2`.
- `.env` files are git-ignored and listed in `.vercelignore`, so secrets live only in Vercel's environment variables.
- Server-side demo switches (outage, lost responses) are kept in memory per serverless instance, so on Vercel they may apply only to some requests. *Simulate offline* runs on the device and always works.

---

## 2. Identity: no login, on purpose

The brief is about offline storage, sync, conflicts and retries, so the app does **not** have accounts, passwords or roles. Every change still says who made it:

- **Device ID**: a random `device-xxxxxxxx`, created once and kept in `localStorage`. Sent as `client_id` with every sync and stored as `updated_by`.
- **Inspector name**: asked for on first launch ("Not now" allowed) and editable any time from **Inspector: …** in the footer. Sent as `user_name` and stored as `updated_by_name`. New inspections fill in the *Inspector* field from it.

Conflict screens use both, for example *"Changed by Asha · device 3f2a9c1e"*. Files: [frontend/src/identity.ts](frontend/src/identity.ts), [frontend/src/components/NameDialog.tsx](frontend/src/components/NameDialog.tsx), `SyncRequest.user_name` in [backend/app/schemas.py](backend/app/schemas.py).

Existing databases get the new `updated_by_name` column automatically on start-up (a guarded `ALTER TABLE` in [backend/app/db.py](backend/app/db.py)).

Real authentication (and roles such as inspector/supervisor) is listed under *What I would add next*. Offline sign-in is a hard problem of its own, so it is out of scope here.

---

## 3. Architecture

```
┌──────────────────────── Browser (React) ───────────────────────┐
│ StatusBanner · InspectionList · InspectionForm · ConflictPanel │
│        │ local edits (instant)                ▲ live queries   │
│        ▼                                      │                │
│ repository.ts ──one transaction──► IndexedDB (Dexie)           │
│                                     ├─ inspections (local copy)│
│                                     ├─ outbox (queued ops)     │
│                                     └─ meta (cursor, ids)      │
│ SyncEngine ◄─ online/offline events, 30s poll, after edits     │
│   drain outbox → POST /sync → apply results + pulled changes   │
│   backoff + jitter on failure                                  │
│ Service worker: caches app shell so the app opens offline      │
└────────────────────────────┬───────────────────────────────────┘
                             │ POST /sync {client_id, last_pulled_seq, ops[]}
┌────────────────────────────▼──── FastAPI ──────────────────────┐
│ for each op: idempotency check → version check → apply         │
│              (change + processed_ops row commit together)      │
│ then: return changes with seq > last_pulled_seq                │
│ SQLite: inspections · processed_ops · sync_counter             │
└────────────────────────────────────────────────────────────────┘
```

### Key files

| Concern | File |
|---|---|
| Local storage (IndexedDB) | [frontend/src/db.ts](frontend/src/db.ts) |
| Local mutations + queueing + conflict resolution | [frontend/src/sync/repository.ts](frontend/src/sync/repository.ts) |
| Sync engine (drain, retry, apply) | [frontend/src/sync/engine.ts](frontend/src/sync/engine.ts) |
| Backoff | [frontend/src/sync/backoff.ts](frontend/src/sync/backoff.ts) |
| User-facing messages | [frontend/src/sync/messages.ts](frontend/src/sync/messages.ts) |
| Offline/online banner | [frontend/src/components/StatusBanner.tsx](frontend/src/components/StatusBanner.tsx) |
| Conflict UI | [frontend/src/components/ConflictPanel.tsx](frontend/src/components/ConflictPanel.tsx) |
| Device ID + inspector name | [frontend/src/identity.ts](frontend/src/identity.ts), [frontend/src/components/NameDialog.tsx](frontend/src/components/NameDialog.tsx) |
| Sync endpoint | [backend/app/main.py](backend/app/main.py), [backend/app/sync.py](backend/app/sync.py) |
| Data model | [backend/app/models.py](backend/app/models.py) |

---

## 4. Sync protocol

```http
POST /sync
{
  "client_id": "device-3f2a9c1e",
  "user_name": "Asha",
  "last_pulled_seq": 41,
  "ops": [
    { "op_id": "6a1f…", "type": "update", "entity_id": "c0ffee…",
      "base_version": 3, "payload": { "status": "failed", "notes": "Valve leaking" } }
  ]
}
```

```json
{
  "results": [
    { "op_id": "6a1f…", "status": "applied | conflict | rejected",
      "message": "…plain-language reason…", "server_record": { "…": "…" }, "replayed": false }
  ],
  "changes": [ "…records with seq > 41, including deletions…" ],
  "server_seq": 44
}
```

One endpoint handles both push and pull, so a device that has been offline catches up in as few round trips as possible.

---

## 5. Design decisions

### Idempotency: retries can never double-apply
Each queued change gets a UUID `op_id` when it is created. The server writes the change and a row in `processed_ops` (holding the full result) **in the same transaction**. If the same `op_id` arrives again, the stored result is returned with `replayed: true` and nothing is applied. This covers the hardest case: **the server saved the change but the response was lost**. The client retries, and the server recognises the op.

A subtle point the client also handles: queued edits to the same record are merged to save requests, **but only into ops that have never been sent** (`attempts === 0`). An op that was sent once may already be committed. Changing its payload under the same `op_id` would make the server replay the old result and silently drop the new edits.

### Conflicts: optimistic concurrency with a version number
Each record has a `version`. Updates and deletes send `base_version`, the version the user's edit started from. If the server has moved on, it does **not** overwrite. It answers `conflict` with its current copy. The device keeps **both** versions and shows a side-by-side comparison:

- **Keep mine**: resend the local values based on the server's current version.
- **Use server's version**: discard the local edit.
- If the record was deleted on the server, "Keep mine" saves the local data as a **new** inspection, so field work is never lost.

Why not last-write-wins? A silent overwrite of an inspector's findings is the worst outcome for an inspection record. Making the user choose costs a click and is only needed in the rare clash.

### Ordering
- Ops are sent in creation order, with **at most one op per record per request**.
- When an op is applied, later queued ops for the same record that were based on the same version move to the new version. Without this, an edit made while the previous one was still in flight would cause a false conflict.
- Records with an unresolved conflict or rejection are held back. Other records keep syncing.

### Change feed: server sequence numbers, not timestamps
Pulls use a server-assigned, monotonically increasing `seq` (`changes where seq > cursor`). Device clocks in the field are unreliable, so timestamps would skip or repeat changes. Deletions are soft deletes (tombstones), so other devices learn about them. Pulled changes **never overwrite a record that still has unsynced local edits**.

### Retries
| Failure | Treated as | Behaviour |
|---|---|---|
| No network, timeout | transient | Ops stay queued, banner shows **Offline**, retry with backoff |
| 5xx, 408, 429 | transient | Ops stay queued, retry with backoff |
| Other 4xx / `rejected` result | permanent | Op marked failed, record shows **Not saved** with *Try again* / *Discard* |

The backoff is exponential with "equal jitter": 0.5–1s, 1–2s, 2–4s and so on, capped at 60s. The jitter stops a fleet of devices that reconnect together from hammering the server. The browser `online` event and **Sync now** skip the wait.

### Built for a remote, hosted database
A hosted Postgres such as Neon may be hundreds of milliseconds away. Measured from the dev machine, one round trip took about 230 ms. The backend is shaped around that:
- **The number of queries per batch is fixed, whatever the batch size.** One query loads the idempotency rows, one locks the affected records (`SELECT … FOR UPDATE`, in id order to avoid deadlocks), one counter update hands out every `seq`, then the writes and one commit. 1 change or 25 changes: about 2.2 s either way.
- **Pulls and reads use a separate AUTOCOMMIT pool,** so a read costs one query with no BEGIN, COMMIT or connection reset (about 0.46 s).
- **Row locks matter on Postgres.** Unlike SQLite, Postgres runs writes concurrently, so without the lock two devices could both pass the version check at the same moment.
- No `pool_pre_ping`, which adds a round trip to every request. Instead connections are recycled after 240 s, before Neon's idle suspend closes them. A request that still hits a dead connection fails with a 5xx, and the client retries it safely.

### Crash safety
- A local record and its queued op are written in **one IndexedDB transaction**.
- Ops left in `sending` state by a closed tab are re-queued at startup. This is safe because of idempotency.
- On the server, a batch and its idempotency records commit together, or not at all. A rejected or conflicting op gets its own answer and does not stop the rest of the batch; an unexpected error rolls the whole batch back and the client retries it.

### User-facing messages
Every state has a plain-language message that says what happened, whether the work is safe, and what to do. Raw error codes are never shown. Examples:

- *"You're offline. Your work is saved on this device. 3 changes will sync automatically when you're back online."*
- *"The server is having trouble. Your 2 changes are safe on this device. Trying again in 8s."*
- *"1 inspection needs your attention. Someone else changed it while you were working."*
- Per record: **Synced** · **Waiting to sync** · **Needs review** · **Not saved**

---

## 6. Demo script (about 3 minutes)

Open **Demo controls** at the bottom of the page.

1. **Offline mode.** Tick *Simulate offline* (or turn off the network in DevTools). Create two inspections and edit one. The banner turns grey, each row shows *Waiting to sync*, and the toasts say the work is saved on the device. Reload the page: the data is still there.
2. **Reconnect.** Untick it. The banner shows *Syncing…*, then *All changes synced*.
3. **Retry with backoff.** Tick *Server outage* and edit a record. The banner counts down to the next retry with growing delays. Untick it and the change goes through.
4. **Idempotency.** Tick *Lost responses* and make several edits. The server saves each one, but half the replies are dropped. The client retries, and the record's `version` (see `GET /inspections/<id>`) increases by exactly one per edit, never twice.
5. **Conflict.** Tick *Simulate offline*, open a synced record, change the notes and save. Then call `POST /debug/inspections/<id>/office-edit` (for example from the API docs at `/docs`), and untick *Simulate offline*. The record shows *Needs review*: "changed by Office (demo)", with a side-by-side comparison. Choose *Keep mine* or *Use server's version*.

The same switches are available as environment variables for the backend: `CHAOS_FAIL_RATE`, `CHAOS_LOSE_RESPONSE_RATE`, `CHAOS_DELAY_MS`. Debug endpoints are on by default for the demo. Turn them off in production with `ENABLE_DEBUG_ENDPOINTS=0`.

---

## 7. Tests

**Backend: [backend/tests/test_sync.py](backend/tests/test_sync.py)** (24 tests)
- The same `op_id` is applied once: replayed inside a batch, across requests, and for updates (no double version bump)
- A stale `base_version` returns a conflict with the server copy, and the losing write is not applied
- Resolving by rebasing on the server version; update after a delete; create with an existing id
- An invalid payload is rejected while the rest of the batch still applies; missing record; missing `base_version`
- Incremental pull by cursor, including tombstones
- **Retries:** after an outage the change applies once; **after a lost response the retry is replayed, not applied again**; repeating a batch 4 times gives the same end state
- **Attribution:** device ID and inspector name are stored on each change and shown in conflicts; the name is optional and length-checked; an existing database gets the new column on start-up

**Frontend: [frontend/src/sync/engine.test.ts](frontend/src/sync/engine.test.ts)** (22 tests, against an in-memory fake of the API with failure injection)
- Offline: saves locally without calling the server; syncs when the connection returns; merges offline edits; a create deleted before sending is dropped
- **Retries:** a network error keeps the op queued and schedules a backoff; delays grow on each consecutive failure; **retries reuse the same op_id**; a lost response is not applied twice; new edits are never merged into an op that may already have reached the server; 4xx is permanent and no longer retried; ops stuck in `sending` are re-sent at startup
- Ordering: an edit made mid-request moves to the new version (no false conflict); one op per record per request
- Conflicts: the record is flagged and both versions are kept; a conflicted op is not re-sent; *Keep mine*, *Use server*, and keep-mine after a server delete
- Pull: records from other devices arrive and deletions apply; pulled data never overwrites unsynced local edits
- Attribution: each sync sends the device ID and inspector name; conflicts carry the name of whoever changed the record

Plus [backoff.test.ts](frontend/src/sync/backoff.test.ts) and [messages.test.ts](frontend/src/sync/messages.test.ts).

---

## 8. What I would add next
- Field-level automatic merge, where the user only chooses when the *same* field changed on both sides
- Photo attachments: upload blobs separately with resumable uploads, and keep only their references in the op
- Authentication and roles (inspector / supervisor), with `client_id` tied to the user and device (today identity is a self-declared name plus device ID, see section 2); pruning old `processed_ops` rows (for example after 30 days)
- Background Sync API, so changes sync even after the tab is closed (where supported)
- Postgres instead of SQLite for multi-instance deployment (the `seq` counter would become a sequence)

---

### Note for locked-down Windows machines
If your machine's application-control policy blocks unsigned native binaries, you may see *"An Application Control policy has blocked this file"*:
- **Launchers:** pip-generated `.exe` files (`uvicorn.exe`, `pytest.exe`) may be blocked. Run them through Python instead: `python -m uvicorn ...`, `python -m pytest`.
- **Backend:** reinstall SQLAlchemy without its compiled speedups:
  `set DISABLE_SQLALCHEMY_CEXT=1 && pip install --force-reinstall --no-deps --no-binary sqlalchemy sqlalchemy`
- **Postgres driver:** `psycopg2` is used when it loads. If the policy blocks it, the backend falls back automatically to pure-Python `pg8000`, which works everywhere but needs about 3 round trips per query, so it is slower against a remote database.
- **Frontend:** the project is pinned to Vite 6 / Vitest 3 (esbuild + Rollup). Vite 8+ uses a newer native bundler (Rolldown) that such policies tend to block.
