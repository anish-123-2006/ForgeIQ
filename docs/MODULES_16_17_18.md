# ForgeIQ Modules 16–18 — Offline PWA, Production Planning and AI Intelligence

This document describes the implementation boundaries for the three final blueprint modules. The implementation follows the project principle that backend services and PostgreSQL remain authoritative for permissions, stock, money and business status.

## Module 16 — Offline-first Salesman PWA

### Delivered
- Web app manifest, brand icons and installable standalone display mode.
- Production service worker caches the app shell and same-origin static assets. `/api` responses are never cached.
- IndexedDB stores a local order queue and a minimal per-user order catalogue.
- Offline identity is a local display/queue affordance for a previously authenticated eligible salesman; no password, access token or session credential is stored there.
- The cached identity is limited to users with `orders:create` and `orders:read:own`, without `orders:read:any`, and who are not required to change their password.
- Queue records are scoped by authenticated user ID and carry a stable client-generated UUID idempotency key.
- Manual sync, browser-online sync and service-worker Background Sync are supported where the browser provides it.
- Retries use exponential backoff with a cap. When the Orders screen is open and the browser is online, a foreground retry timer schedules pending retries; Background Sync is also used where supported. Authentication errors become `auth_required`; server validation errors become `conflict` and require user review/retry.
- At sync time the API authenticates the current session and revalidates assigned customer, active product variant and current price. The server's unique `(salesman_user_id, idempotency_key)` constraint prevents duplicate orders.
- `offline_sync_events` stores immutable server acceptance evidence. The order is never presented as approved until accepted by the server and subsequently approved by factory staff.
- Optional `requiredBy` delivery date is stored on the server order and can be used by the planning horizon.

### Key files and endpoints
- `public/manifest.webmanifest`, `public/sw.js`, `public/icons/`
- `src/lib/offline-orders.ts`, `src/lib/auth.tsx`, `src/pages/Operations.tsx`
- `POST /api/orders` accepts an idempotency key and optional offline metadata; `GET /api/auth/me` is used by the service worker to identify the active server session.

### Important boundaries
- Use `npm run build` then `npm run preview` to test the service worker; registration is deliberately production-only.
- IndexedDB data is local to the browser profile. The cached catalogue is limited to assigned customer/product fields needed for order capture, but local browser storage is not a secure vault. Avoid shared browser profiles or clear local site data between users.
- No protected API can be used while offline. A cached identity can only open the salesman order capture view and create a local pending draft. Every sync is authenticated and authorized again by the server.

## Module 17 — Smart Production Planning

### Delivered
- Planning API creates and persists immutable recommendation snapshots.
- Demand is grouped per product variant, not mixed across unrelated pack sizes.
- Approved demand is included by default. Submitted demand is excluded unless the user explicitly includes it as tentative demand.
- Optional `requiredBy` horizon includes open orders with no required date or due on/before the selected date.
- Existing approved reservations count as coverage for their own demand; all active reservations are deducted from on-hand stock before available stock is calculated.
- The active BOM version determines expected output per batch and required material/packaging quantities.
- Unit conversion normalizes material requirements into each inventory item's base unit. Incompatible units are surfaced as a conversion issue.
- Recommendation snapshots store the demand, reservation, stock, BOM, material requirement and source-order evidence used for the calculation.
- Planning does not create a production run, reserve stock, issue material or write stock movements.

### Formula

`available = max(0, onHand - totalActiveReservations)`

`uncoveredDemand = max(0, includedDemand - reservationsForThatDemand)`

`netProduction = max(0, uncoveredDemand - available)`

`recommendedBatches = ceil(netProduction / activeBOMExpectedOutput)`

`expectedSurplus = recommendedBatches * activeBOMExpectedOutput - netProduction`

The calculation is per product variant. Do not add quantities or batch outputs across different variants as if they shared a unit/recipe.

### API
- `GET /api/planning/runs`
- `GET /api/planning/runs/:id`
- `POST /api/planning/runs` (requires `planning:manage`)

Pure calculation logic is in `apps/api/src/modules/planning/planning.rules.ts`, with unit tests in `planning.rules.test.ts`.

## Module 18 — AI Intelligence

### Delivered
- Assistant uses only allow-listed backend queries chosen from the authenticated user's permissions: posted production runs/exceptions, inventory/reorder data, and invoice receivables.
- It never exposes arbitrary SQL, database credentials, tools for mutations or an unrestricted data connection to the model.
- Each factual result includes exact source references created by the backend.
- Default `AI_PROVIDER=disabled` produces deterministic evidence summaries without calling an LLM.
- Optional `AI_PROVIDER=openai` calls the OpenAI Responses API with a strict JSON Schema response format and `store: false`.
- Provider output is parsed through Zod and then independently checked: every finding must cite authorized source IDs, and numeric claims must exist in the authorized facts. Unsupported output falls back to deterministic evidence.
- Refusals, incomplete results, API errors and invalid output are handled without treating them as facts.
- Requests, provider/model, prompt version, permission scope and source references are persisted. Feedback is append-only and user-scoped.
- Ask endpoint is rate-limited. Feedback permission is separate from read/ask permission.

### API
- `GET /api/assistant/history`
- `POST /api/assistant/ask`
- `POST /api/assistant/:requestId/feedback`

### Configuration

In `apps/api/.env` only:

```env
AI_PROVIDER=disabled
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
```

For an optional live provider, set `AI_PROVIDER=openai` and a private server-side API key. Never add the key to Vite/frontend environment variables or commit `.env`.

### Guardrails
- AI output is advisory and read-only.
- The backend computes all stock, tax, payment and production values.
- The model cannot approve orders, issue inventory, post production, invoice, dispatch, allocate/reverse payments or alter settings.
- The system distinguishes recorded facts from follow-up questions; it must not invent a cause for a variance.

## Acceptance checks

1. Sign in as a salesman online, load the customer/product list, build a production preview, disable network and save an order. The queue must say pending—not approved.
2. Reload the installed PWA while offline. The cached salesman view and queue should still be visible; protected APIs must be unavailable.
3. Reconnect while the same salesman session is active. The queue should synchronize; repeating the same UUID must not create another sales order.
4. Reconnect under a different account. The background worker must not replay the previous user's queue.
5. Generate a plan for 320 packets of demand and 88 available packets with 200 expected packets per batch. It should recommend 232 packets net, 2 batches and 168 expected surplus, and create no stock movements.
6. Generate a plan with approved reservations already covering demand. The same reserved quantity must not be subtracted twice.
7. Run with `AI_PROVIDER=disabled`; receive a deterministic evidence summary and source refs.
8. Enable the optional provider in a private server environment; verify a factual finding cites only returned source IDs. Unsupported citations or numeric claims must be rejected to deterministic fallback.
9. Confirm assistant request history is user-scoped, feedback requires its own permission, and the assistant API contains no write actions for business records.

## Known limitations

- Background Sync depends on browser support; manual sync and foreground online events remain available as fallback.
- The offline app-shell path must be verified through a production build/preview and on the target browser/device.
- Service workers do not cache authenticated API responses, and the app does not pretend that locally queued orders are server-approved.
- AI factual grounding uses an explicit numeric allow-list. This is intentionally conservative and can cause a valid but differently formatted LLM answer to fall back to deterministic output.
- The assistant's current evidence scope is intentionally limited. More query types should be added as explicit backend functions with permission tests, not by exposing SQL to the model.
