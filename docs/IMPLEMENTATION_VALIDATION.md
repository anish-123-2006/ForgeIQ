# ForgeIQ implementation validation record — Modules 01–18

## Checks completed in the authoring environment

- Parsed all 82 non-declaration TypeScript/TSX source files with the installed TypeScript transpiler: zero syntax diagnostics.
- Checked all relative TypeScript imports (including NodeNext `.js` specifiers resolved to `.ts`/`.tsx` source): no unresolved local imports.
- `node --check public/sw.js`: passed.
- Parsed `public/manifest.webmanifest` and both package JSON files: valid JSON.
- Executed the pure production-planning rules directly: 5/5 checks passed, including the 320-demand / 88-stock benchmark, reservation de-duplication, optional submitted demand and invalid zero-output rejection.
- Added unit tests for assistant evidence grounding: authorized source IDs, missing/unauthorized citations, invented numeric claims and signed variance. The Vitest runner could not be executed in this environment because dependencies are not installed.
- Fixed an idempotent offline-order retry race so the concurrent duplicate path also records server acceptance evidence in `offline_sync_events`.
- Executed the existing pure frontend benchmark against `src/lib/domain.ts`: 11/11 expected outputs passed in the previous verified run (stock balances, variance, GST, outstanding, shortage and illustrative cost per packet).
- Executed isolated payment and costing business-rule checks: 11/11 passed, including 4312.5 paise/kg weighted average, ₹1,725 flour issue cost, FIFO/last-price methods, ₹3,875 invoice outstanding, unapplied payment, over-allocation rejection, ₹7,875 GST total and role-permission boundaries.
- Validated package JSON and TypeScript configuration JSON.
- Reviewed route-to-screen wiring for Modules 11–15.
- Added initial production exception history events and routed legacy production exception explanation/acknowledgement endpoints through the same validated lifecycle service.
- Reconciliation logic includes production issue/output net of compensating production reversal movements.
- Reviewed offline session behaviour: cached identity is a UI-only snapshot for eligible salesmen; API sync and approval always require a live server session. IndexedDB order rows are scoped by actor ID and the worker checks `/api/auth/me` before replay.
- Reviewed planning service to confirm it persists recommendation snapshots only and does not write stock movements or create production runs.
- Reviewed Module 18 Responses API Structured Outputs request and independent citation/numeric validation. See [OpenAI Structured Outputs documentation](https://developers.openai.com/api/docs/guides/structured-outputs) for the provider schema feature; ForgeIQ performs its own business validation after parsing.
- Verified ZIP archive integrity after packaging.

## Checks not completed

The authoring environment could not complete npm dependency installation because package registry access timed out. No live Neon database credentials were available in the authoring environment. Therefore these are **not claimed as passed**:

- Full frontend TypeScript semantic check and Vite production build.
- Full Express API TypeScript build.
- Vitest execution (including the new assistant grounding tests; test files were authored/updated, but the runner could not be installed/run here).
- SQL migration execution against Neon.
- End-to-end testing of payments, costing, exception lifecycle, reconciliation or reports against Neon.
- Database concurrency/rollback tests.

The static syntax scan does not replace TypeScript semantic compilation or runtime/integration verification.

## Run locally with Neon (no Docker required)

Use a disposable Neon branch for first verification. In `apps/api/.env`, set the Neon pooled connection string with `sslmode=require`, a unique `SESSION_SECRET`, and bootstrap owner credentials. Then run from the project root:

```powershell
npm install
cd apps/api
npm install
cd ../..
npm run db:migrate
npm run db:seed
npm run db:bootstrap-admin
npm run build
npm run build:api
npm run test:api
```

Start the API and frontend in separate terminals:

```powershell
npm run dev:api
```

```powershell
npm run dev
```

Open `http://localhost:5173`, sign in as the bootstrap owner, and verify the workflows documented in `MODULES_10_11_12_13_14_15.md` and `MODULES_16_17_18.md`.

To test the service worker and install prompt, run `npm run build` followed by `npm run preview` and use the preview URL. The worker intentionally does not register under `npm run dev`.

## Important implementation boundaries

- Module 10 invoice print uses browser print / Save as PDF, not a server-generated PDF binary.
- Credit notes after dispatch still require a customer-return inspection and accepted stock receipt workflow before inventory can be restored.
- Receivables ageing currently uses invoice date because no due-date / customer credit-term policy is defined.
- Stock reports show current on-hand balances; selected date ranges filter movement history and do not reconstruct historical balances as-of a past date.
- Cost snapshots are immutable. Revaluing historical cost layers after production reversals is an additional valuation edge case and should be reviewed before relying on reversal-heavy costing.
- GST figures are exercise configuration and the app does not integrate with GSTN or perform official government filing.
- Background Sync availability depends on the browser. Manual sync and foreground online events provide fallback paths.
- Cached salesman identity is for local queue access only; it is not a reusable authentication credential. All synchronization requires a live authenticated server session.
- The assistant's numeric grounding guard is intentionally conservative. If an LLM formats a supported amount/quantity in a way the guard cannot match to evidence, ForgeIQ falls back to deterministic output.
- Assistant evidence scope is intentionally limited to allow-listed production, inventory and receivable queries; new query types must be explicitly added with permission checks.
