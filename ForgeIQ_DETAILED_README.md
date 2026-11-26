# ForgeIQ — Manufacturing Operations & Audit Intelligence Platform

> **Manufacturing. Measured. Accounted.**
>
> ForgeIQ is an integrated order-to-audit platform for a small packaged-food manufacturer. It connects purchasing, inventory, production, sales, GST billing, dispatch, collections, costing, audit and reporting in one application.

This repository is the complete ForgeIQ implementation for the **NIT Tiruchirappalli — Order-to-Audit System for a Small Food Manufacturer** project. It includes Modules 01–18 described in the project blueprint.

---

## Contents

1. [Project at a glance](#1-project-at-a-glance)
2. [What problem does ForgeIQ solve?](#2-what-problem-does-forgeiq-solve)
3. [Features by module](#3-features-by-module)
4. [Technology stack](#4-technology-stack)
5. [Architecture and data flow](#5-architecture-and-data-flow)
6. [Judge quick start](#6-judge-quick-start)
7. [Detailed setup on Windows with Neon](#7-detailed-setup-on-windows-with-neon)
8. [Environment configuration](#8-environment-configuration)
9. [Database migrations and seed data](#9-database-migrations-and-seed-data)
10. [Demo accounts and role login](#10-demo-accounts-and-role-login)
11. [How to create a user for an existing role](#11-how-to-create-a-user-for-an-existing-role)
12. [How to add a genuinely new/custom role](#12-how-to-add-a-genuinely-newcustom-role)
13. [Role permissions and what each judge can test](#13-role-permissions-and-what-each-judge-can-test)
14. [End-to-end judge walkthrough](#14-end-to-end-judge-walkthrough)
15. [Mandatory benchmark scenario](#15-mandatory-benchmark-scenario)
16. [How to run tests and production builds](#16-how-to-run-tests-and-production-builds)
17. [PWA and offline-order testing](#17-pwa-and-offline-order-testing)
18. [Optional AI configuration](#18-optional-ai-configuration)
19. [API overview](#19-api-overview)
20. [Security and data-integrity design](#20-security-and-data-integrity-design)
21. [Repository structure](#21-repository-structure)
22. [Troubleshooting](#22-troubleshooting)
23. [Known limitations and honest implementation boundaries](#23-known-limitations-and-honest-implementation-boundaries)
24. [What judges should evaluate](#24-what-judges-should-evaluate)
25. [Competition submission checklist](#25-competition-submission-checklist)
26. [Developer workflow](#26-developer-workflow)

---

## 1. Project at a glance

| Item | Details |
|---|---|
| Project | ForgeIQ |
| Category | Manufacturing ERP, inventory, production and audit intelligence |
| Problem | Order-to-Audit System for a Small Food Manufacturer |
| Frontend | React 18, Vite, TypeScript, Tailwind CSS |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL (Neon is the recommended hosted option) |
| ORM | Drizzle ORM, with SQL migrations for database-specific constraints and triggers |
| Authentication | Email/password, bcrypt password hashing, PostgreSQL-backed sessions |
| Authorization | Server-enforced role-based access control (RBAC) |
| Offline capability | PWA, service worker, IndexedDB order queue |
| Optional AI | OpenAI Responses API; disabled by default |
| Frontend local URL | `http://localhost:5180` |
| Backend local URL | `http://localhost:4000` |
| API health check | `http://localhost:4000/api/health` |

### One-sentence description

ForgeIQ connects every important factory transaction—from raw-material purchase and production to customer order, invoice, dispatch and payment—and makes the resulting stock, cost and audit figures traceable to their source records.

---

## 2. What problem does ForgeIQ solve?

A small food manufacturer may manage field-sales orders, purchasing, stock, production, invoices and accounts in different spreadsheets or paper records. This creates repeated data entry, stock mismatches, weak visibility into wastage and time-consuming month-end reporting.

ForgeIQ connects the two business loops.

### Sales loop

```text
Salesman order
    ↓
Admin verification and stock availability
    ↓
Order approval and stock reservation
    ↓
GST invoice
    ↓
Dispatch and finished-goods stock issue
    ↓
Customer payment and receivable balance
    ↓
Sales, GST and collection reports
```

### Production loop

```text
Supplier purchase
    ↓
Goods receipt and stock-ledger posting
    ↓
BOM selection
    ↓
Production run and actual consumption
    ↓
Finished-goods output
    ↓
Yield / consumption variance investigation
    ↓
Production costing
    ↓
Inventory and audit reports
```

The loops meet at finished-goods inventory. The same posted source records feed operational screens, dashboards, costing and reconciliation.

### Core design principle

**The backend is the source of truth.** The server and PostgreSQL enforce permissions, quantities, tax arithmetic, stock movements, posting rules and transaction status. The frontend presents those capabilities. The optional AI layer explains authorized evidence; it does not post business transactions.

---

## 3. Features by module

The project is organized into 18 modules. The descriptions below summarize the implemented scope and link to deeper module notes in `docs/`.

| Module | Name | Main capabilities |
|---|---|---|
| 01 | Authentication and RBAC | Login/logout, password changes, sessions, five roles, user administration, permission middleware and security audit events |
| 02 | Master Data Management | Inventory items, product families/variants, customers, suppliers, price lists and customer-price-list assignment |
| 03 | Unit & Measurement Engine | Unit catalogue, dimensional validation, direct/inverse/multi-step conversions and base-unit normalization |
| 04 | Factory Configuration | Factory identity, GST exercise settings, financial-year/invoice configuration, costing policy, variance tolerance, reorder levels and setting history |
| 05 | Purchase Management | Supplier-linked draft purchases, goods receipt, received quantities and receipt posting to the stock ledger |
| 06 | Inventory & Stock Ledger | Ledger-derived balances, reservations, available stock, physical counts, adjustments and movement history |
| 07 | BOM Management | BOM headers, draft/active/retired versions, component lines, effective dates and product-variant association |
| 08 | Production Management | Draft runs, BOM snapshots, actual issues/output, atomic posting, variance exceptions and reversals |
| 09 | Sales & Order Management | Multi-line orders, assigned-customer access, customer price snapshots, approval/rejection, reservations and idempotency |
| 10 | GST Billing & Dispatch | Invoice snapshots, financial-year numbering, CGST/SGST or IGST, dispatch posting and credit notes |
| 11 | Payments & Receivables | Receipts, allocations across invoices, unapplied balances, reversals, statements and ageing buckets |
| 12 | Production Costing | Weighted-average, FIFO and last-purchase-price valuation, overheads, cost snapshots and unit margin |
| 13 | Production Intelligence | Exception lifecycle, evidence, supervisor explanation, owner acknowledgement and investigation history |
| 14 | Audit & Reconciliation | Stock, purchase, production, dispatch, invoice, payment and reservation checks with stored evidence |
| 15 | Reports & Dashboards | Sales, GST, purchases, stock, production, costing, collections, receivables, CSV export and permission-scoped KPIs |
| 16 | Offline-first Salesman PWA | Installable shell, IndexedDB queue, user-scoped local orders, retry/backoff and server-side idempotent sync |
| 17 | Smart Production Planning | Demand, reservations, available stock, active BOM, batch recommendations, material requirements and saved plans |
| 18 | AI Intelligence | Evidence-grounded production/inventory/receivables assistant with structured output and read-only guardrails |

More detailed implementation notes:

- `docs/MODULE_01_AUTHENTICATION_AND_RBAC.md`
- `docs/MODULES_02_03_04_05.md`
- `docs/MODULES_06_07_08_09_10.md`
- `docs/MODULES_10_11_12_13_14_15.md`
- `docs/MODULES_16_17_18.md`
- `docs/IMPLEMENTATION_VALIDATION.md`

---

## 4. Technology stack

### Frontend

- **React 18** — component-based user interface.
- **Vite** — local development server and production bundler.
- **TypeScript** — shared types and compile-time checks.
- **Tailwind CSS 3** — styling and responsive layouts.
- **Lucide React** — icons.
- **React Context** — authentication and application-wide context.
- **IndexedDB** — local salesman order queue and cached order options.

### Backend

- **Node.js** — server runtime.
- **Express** — REST API and middleware.
- **TypeScript** — API/service types.
- **Drizzle ORM** — typed data access.
- **PostgreSQL `pg` pool** — database connectivity.
- **Zod** — request/configuration validation.
- **bcryptjs** — password hashing.
- **express-session + connect-pg-simple** — PostgreSQL-backed sessions.
- **Helmet, CORS and express-rate-limit** — HTTP security headers, allowed-origin checks and rate limiting.

### Database

- PostgreSQL is the authoritative data store.
- Neon is the recommended hosted PostgreSQL provider for local development and judge evaluation.
- SQL migrations create constraints, indexes, posting protections and append-only triggers.

### Testing

- Vitest for API/domain unit tests.
- TypeScript builds for frontend and backend.
- The included project validation record identifies what has and has not been verified in the authoring environment.

---

## 5. Architecture and data flow

```text
┌──────────────────────────────────────────────────────────────┐
│                         Browser                              │
│                                                              │
│  React + Vite + TypeScript                                    │
│  Login · Overview · Orders · Inventory · Production · Reports│
│  PWA shell · IndexedDB offline order queue                    │
└──────────────────────────────┬───────────────────────────────┘
                               │ HTTP / JSON + session cookie
                               │ /api/* proxied by Vite in development
┌──────────────────────────────▼───────────────────────────────┐
│                      Express API                             │
│                                                              │
│  Authentication · Session · RBAC · Request validation        │
│  Masters · Units · Settings · Purchases · Inventory          │
│  BOM · Production · Orders · Billing · Payments               │
│  Costing · Intelligence · Reconciliation · Reports · Planning│
│  AI evidence retrieval (optional, read-only)                   │
└──────────────────────────────┬───────────────────────────────┘
                               │ Drizzle / SQL / transactions
┌──────────────────────────────▼───────────────────────────────┐
│                       PostgreSQL                             │
│                                                              │
│  Users / Roles / Permissions / Sessions                      │
│  Masters / Units / Factory settings                          │
│  Purchases / Stock movements / Reservations                  │
│  BOM / Production / Orders / Invoices / Dispatches            │
│  Payments / Costs / Exceptions / Reconciliations / Reports   │
└──────────────────────────────────────────────────────────────┘
```

### Important data-flow rules

1. **Stable IDs:** transactions reference master records by database ID, not only by editable display name.
2. **Stock ledger:** on-hand stock is derived from opening balances and posted stock movements. A posted movement is not edited or deleted; a correction uses a new adjustment/reversal movement.
3. **Posting:** operations that change related business records use database transactions. For example, production posting creates material issues and finished-good output together.
4. **Reservations:** order approval reserves finished goods. Dispatch consumes the reservation and posts the stock issue.
5. **Money:** monetary values use integer paise or PostgreSQL exact numeric types; the app does not use binary floating-point as the money source of truth.
6. **Permissions:** the frontend hides unavailable actions for usability, but every protected API checks server-assigned permissions.
7. **Historical snapshots:** invoices, production runs, costing and reconciliation records preserve the facts/configuration used at posting/calculation time.
8. **AI:** AI receives allow-listed, authorized evidence. It has no database credentials, arbitrary SQL capability or business write endpoints.

---

## 6. Judge quick start

This is the shortest path for a judge who has received the repository and wants to run ForgeIQ locally.

### What the judge needs

- Windows 10/11, macOS or Linux.
- Node.js 20 or newer recommended.
- npm (included with Node.js).
- Git (optional if the project is provided as a ZIP).
- A PostgreSQL database. **Neon is recommended; Docker is not required.**
- Internet access for dependency installation and a hosted Neon database.

### Quick-start checklist

1. Extract the ForgeIQ ZIP into a folder, for example `C:\Projects\forgeiq`.
2. Open that folder in VS Code.
3. Install root and API dependencies.
4. Create `apps/api/.env` from `apps/api/.env.example`.
5. Create a Neon PostgreSQL project/branch and put its pooled connection string in `DATABASE_URL`.
6. Configure the session secret, bootstrap owner and demo role passwords.
7. Run migrations and seed data.
8. Create the initial Owner and five judge demo accounts.
9. Start the backend and frontend in two terminals.
10. Open `http://localhost:5180` and sign in using one of the demo accounts in [Section 10](#10-demo-accounts-and-role-login).

**The judge does not need Docker when using Neon.** The optional local Docker/PostgreSQL route is described later in this README.

---

## 7. Detailed setup on Windows with Neon

### Step 1 — Extract and open the project

Extract the ZIP. The folder you open in VS Code must be the directory containing the root `package.json`, `vite.config.ts`, `src/` and `apps/` folders.

Example:

```powershell
cd C:\Projects\forgeiq
code .
```

Do not open `src/` or `apps/api/` as the project root.

### Step 2 — Check Node.js and npm

In PowerShell:

```powershell
node -v
npm -v
```

Use Node.js 20 or newer. If PowerShell says `node` or `npm` is not recognized, install Node.js and open a new terminal.

### Step 3 — Install frontend/root dependencies

From the ForgeIQ root:

```powershell
npm install
```

### Step 4 — Install backend dependencies

```powershell
cd apps/api
npm install
cd ../..
```

After this, your PowerShell location should again be the ForgeIQ root.

### Step 5 — Create a Neon database

1. Open [Neon Console](https://console.neon.tech/).
2. Sign in or create an account.
3. Create a new project, for example `forgeiq-judge`.
4. Create or select a dedicated branch/database for this evaluation.
5. Open the **Connect** dialog.
6. Select the branch and database you intend to use.
7. Copy the PostgreSQL connection string. For this Node API, use Neon's pooled connection string when available.
8. Preserve the SSL parameter (`sslmode=require`) in the connection string.

Use a separate disposable Neon branch/database for testing. Do not point a destructive or experimental test run at a production database.

### Step 6 — Create the API environment file

From the ForgeIQ root:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
```

Open `apps/api/.env` in VS Code. Replace the placeholder values. See [Section 8](#8-environment-configuration) for every variable.

### Step 7 — Configure Neon and secrets

At minimum, set:

- `DATABASE_URL` — your Neon PostgreSQL connection string.
- `FRONTEND_ORIGIN=http://localhost:5180` — must match the Vite origin.
- `SESSION_SECRET` — a unique random secret of at least 32 characters.
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` — the initial Owner/bootstrap account.
- `DEMO_*_PASSWORD` — the five distinct role demo passwords used by the judge seed script when the database is remote/hosted.

Do not paste credentials into source code, commit `.env`, or publish database passwords in GitHub.

### Step 8 — Apply database migrations

From the ForgeIQ root:

```powershell
npm run db:migrate
```

The migration runner applies numbered SQL migration files in order and records applied filenames in `forgeiq_schema_migrations`. If a migration is already applied, it reports that it is already applied and skips it.

### Step 9 — Seed roles, permissions, units and benchmark masters

```powershell
npm run db:seed
```

This creates/updates the five built-in roles and permission mappings, then seeds the unit catalogue, conversions, benchmark inventory, product family/variant, customers, supplier, price list, default settings, BOM and opening stock movements.

### Step 10 — Create the initial Owner account

```powershell
npm run db:bootstrap-admin
```

The `ADMIN_EMAIL` account in `apps/api/.env` is assigned the `owner` role. This is the initial administrator/Owner account for the database.

### Step 11 — Create the five judge demo accounts

```powershell
npm run db:seed-demo-users
```

This creates/updates the five preconfigured `judge.*@forgeiq.test` accounts and assigns their built-in roles. On a Neon/remote database, the five `DEMO_*_PASSWORD` values must be present in `.env` and must all be distinct. The seeder does not print passwords.

The salesman demo account is initially assigned to **Retailer A**. An Owner or Admin can assign additional customers from the **Orders → Salesman customer access** section.

### Step 12 — Start the backend

Open a VS Code terminal at the ForgeIQ root:

```powershell
npm run dev:api
```

Expected API address:

```text
http://localhost:4000
```

Check its health endpoint in a browser:

```text
http://localhost:4000/api/health
```

Expected response:

```json
{"status":"ok","service":"forgeiq-api"}
```

Keep this terminal running.

### Step 13 — Start the frontend

Open a second VS Code terminal at the ForgeIQ root:

```powershell
npm run dev
```

Vite is configured to use port `5180` with `strictPort: true`. Open:

**http://localhost:5180**

The Vite development server proxies `/api` requests to the Express API at `http://localhost:4000`. The browser therefore uses the frontend origin and sends the HTTP-only session cookie with API calls.

### Step 14 — Sign in

Use one of the demo accounts in Section 10. The dashboard and navigation are determined by the role permissions returned by the backend.

---

## 8. Environment configuration

Environment file location:

```text
apps/api/.env
```

The checked-in template is `apps/api/.env.example`. The actual `.env` file must remain local and must not be committed.

| Variable | Required? | Purpose |
|---|---|---|
| `NODE_ENV` | No | `development`, `test` or `production`; defaults to `development` |
| `PORT` | No | Express API port; defaults to `4000` |
| `DATABASE_URL` | **Yes** | PostgreSQL/Neon connection string |
| `FRONTEND_ORIGIN` | Recommended | Exact browser origin allowed by CORS and the mutation Origin check; use `http://localhost:5180` for Vite development |
| `SESSION_SECRET` | **Yes** | Random session-signing secret; at least 32 characters |
| `COOKIE_SECURE` | No | `false` for local HTTP; set `true` behind HTTPS in production |
| `SESSION_TTL_HOURS` | No | Session lifetime in hours; defaults to 8 |
| `ADMIN_NAME` | For bootstrap | Name for the initial Owner account |
| `ADMIN_EMAIL` | For bootstrap | Email for the initial Owner account |
| `ADMIN_PASSWORD` | For bootstrap | Strong password for the initial Owner account; at least 12 characters with letters and numbers |
| `DEMO_SALESMAN_PASSWORD` | For remote demo seeding | Password for the salesman demo account |
| `DEMO_ADMIN_PASSWORD` | For remote demo seeding | Password for the factory-admin demo account |
| `DEMO_PRODUCTION_PASSWORD` | For remote demo seeding | Password for the production demo account |
| `DEMO_AUDITOR_PASSWORD` | For remote demo seeding | Password for the auditor demo account |
| `DEMO_OWNER_PASSWORD` | For remote demo seeding | Password for the Owner demo account |
| `AI_PROVIDER` | No | `disabled` by default; set `openai` to enable the optional provider |
| `OPENAI_API_KEY` | Only for live AI | Private server-side OpenAI API key; never place in frontend variables |
| `OPENAI_MODEL` | No | Model identifier; code default is `gpt-4o-mini` |

### Example `apps/api/.env` for Neon

The demo password values below are intentionally disposable competition credentials. Use them only in a dedicated judge/demo database. Do not reuse these passwords for real accounts.

```env
NODE_ENV=development
PORT=4000
DATABASE_URL="postgresql://USER:PASSWORD@YOUR-NEON-POOLER-HOST/forgeiq?sslmode=require"
FRONTEND_ORIGIN=http://localhost:5180
SESSION_SECRET=replace-this-with-a-unique-random-secret-at-least-32-characters
COOKIE_SECURE=false
SESSION_TTL_HOURS=8

ADMIN_NAME=ForgeIQ Judge Owner
ADMIN_EMAIL=owner@your-demo-factory.test
ADMIN_PASSWORD=ChangeThisBootstrapPassword2026!

DEMO_SALESMAN_PASSWORD=SalesmanDemo2026!
DEMO_ADMIN_PASSWORD=FactoryAdmin2026!
DEMO_PRODUCTION_PASSWORD=ProductionDemo2026!
DEMO_AUDITOR_PASSWORD=AuditorDemo2026!
DEMO_OWNER_PASSWORD=OwnerDemo2026!

AI_PROVIDER=disabled
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
```

Replace the Neon URL, session secret and bootstrap password with your own values. Do not copy the placeholder database URL literally.

### Local PostgreSQL with Docker (optional alternative)

Neon is the recommended option and Docker is not required. If a judge prefers a local database and has Docker Desktop installed, the repository includes a PostgreSQL 16 Compose service:

```powershell
docker compose up -d postgres
```

For this local Compose database, set:

```env
DATABASE_URL=postgres://forgeiq:forgeiq_dev_password@localhost:5432/forgeiq
```

The demo seeder detects a loopback database host (`localhost`, `127.0.0.1` or `::1`) and uses the published local-only demo passwords described in Section 10. For any hosted/non-local database, it requires the five `DEMO_*_PASSWORD` variables.

Stop the local database with:

```powershell
docker compose down
```

Do not run `docker compose down -v` unless you intentionally want to delete the local PostgreSQL data volume.

---

## 9. Database migrations and seed data

### Migration files

The migration runner applies these files in numerical order:

1. `0001_auth_rbac.sql` — users, roles, permissions, user-role assignments and audit/session foundations.
2. `0002_units.sql` — unit catalogue and conversions.
3. `0003_master_data.sql` — inventory items, products/variants, customers, suppliers and price lists.
4. `0004_factory_settings.sql` — factory configuration and version history.
5. `0005_purchases_and_stock_ledger.sql` — purchases, receipts and stock movement ledger.
6. `0006_inventory_bom_production_sales_billing.sql` — adjustments, BOM, production, sales orders, reservations, invoices and dispatch.
7. `0007_payments_costing_intelligence_reconciliation.sql` — payments, allocations/reversals, costing, exception history and reconciliation.
8. `0008_offline_planning_ai.sql` — offline sync evidence, planning snapshots and assistant request/feedback records.

### What `npm run db:seed` creates

- Five built-in roles and the permission catalogue/mappings.
- Unit catalogue: kg, g, litre, ml, piece, packet and carton.
- Compatible unit conversions (for example g to kg, ml to L and carton-to-packet capacity).
- Benchmark inventory items: Flour, Cooking oil, Salt & spice mix, 200 g pouch, carton and Murukku 200 g finished good.
- Product family `Murukku` and product variant `Murukku 200 g`.
- Retailer A (Tamil Nadu) and Distributor B (Karnataka).
- Benchmark supplier and default wholesale price list.
- Active benchmark BOM for Murukku 200 g.
- Factory settings: 5% exercise GST, 3% example variance tolerance and weighted-average costing.
- Opening stock movements and reorder levels.

The seed is intended to be repeatable. It uses stable business codes and conflict handling to avoid duplicating seed records. It is not a database reset command.

### Setup commands summary

From the repository root:

```powershell
npm run db:migrate
npm run db:seed
npm run db:bootstrap-admin
npm run db:seed-demo-users
```

**Do not confuse seeding with resetting.** These commands apply migrations and insert/update known seed records; they do not provide a clean-slate reset of prior judge activity. For a fresh judging run, create a new disposable Neon branch/database and initialize it once.

---

## 10. Demo accounts and role login

ForgeIQ contains five built-in roles and five judge demo accounts. These accounts are intended only for a disposable demo database.

### Judge login credentials

| Role | Demo email | Demo password |
|---|---|---|
| Owner | `judge.owner@forgeiq.test` | `OwnerDemo2026!` |
| Factory Admin | `judge.admin@forgeiq.test` | `FactoryAdmin2026!` |
| Salesman | `judge.salesman@forgeiq.test` | `SalesmanDemo2026!` |
| Production Supervisor | `judge.production@forgeiq.test` | `ProductionDemo2026!` |
| Accountant / Auditor | `judge.auditor@forgeiq.test` | `AuditorDemo2026!` |

**These are demo-only accounts.** They are inserted by `npm run db:seed-demo-users` for local/competition evaluation. They are not real factory employees, do not have real mailboxes and must not be used in a production deployment.

For a local database whose URL host is `localhost`, `127.0.0.1` or `::1`, the seeder uses these published local-only passwords internally. For Neon or any non-local database, configure the five matching `DEMO_*_PASSWORD` variables in `apps/api/.env` before running the seeder. Each password must be at least 12 characters and the five values must be different.

### Create or refresh demo accounts

After migrations and the regular seed have completed:

```powershell
npm run db:seed-demo-users
```

The command prints the demo role/email list but does not print passwords. Running it again resets the demo account password hashes to the password values configured in the environment, reactivates those accounts and restores their built-in role assignments. Run it only against the dedicated demo database.

The demo seeder initially assigns the demo salesman to Retailer A. To test another customer, sign in as Owner or Admin and use **Orders → Salesman customer access** to assign Distributor B (or another active customer) to the salesman.

### How to sign in as another role

1. Start ForgeIQ and open `http://localhost:5180`.
2. Sign in using the email/password for the role you want to test.
3. Use the visible role label near the top-right to confirm which account is active.
4. Click the **Sign out** icon/button in the top-right.
5. Sign in with the next role's credentials.
6. Observe that the sidebar and available actions change according to the permissions returned by the backend.

For testing multiple roles at the same time, use separate browser profiles or private/incognito windows. A session cookie belongs to a browser profile; logging in as another account in the same profile replaces the active session.

### What happens to passwords?

- The demo seeder stores bcrypt password hashes, not plaintext passwords.
- Demo accounts are seeded with their documented credentials and are ready for judge login.
- Accounts created through **Users & access** receive a randomly generated temporary password. The administrator sees it once after creation/reset and must share it with the user through an approved secure channel.
- A newly created or admin-reset user must change the temporary password at first login before using protected features.
- ForgeIQ does not currently send invitation or password-reset emails.

---

## 11. How to create a user for an existing role

This is the normal way to give a new employee or judge account access to ForgeIQ. You do **not** need to create a new role if one of the five existing roles is suitable.

### Step 1 — Sign in as Owner or Factory Admin

- Owner can create users and assign any of the five built-in roles.
- Factory Admin can create operational accounts and assign roles other than `admin` and `owner`.
- Only an existing Owner can grant `admin` or `owner` access.

### Step 2 — Open Users & access

In the sidebar, open **Users & access**. This page is visible to accounts with the `users:manage` permission.

### Step 3 — Create the user

In **Create user account**:

1. Enter the person's full name.
2. Enter a unique work email address.
3. Select one or more existing roles using the checkboxes.
4. Click **Create account**.
5. Copy the temporary password shown in the one-time password panel. It is not displayed again after it is hidden or the page/session is lost.
6. Share the password securely with the new user.

A user can have more than one role. Permissions are additive across assigned roles. Assign only the roles the person actually needs.

### Step 4 — First login as the new user

1. Sign out of the administrator account.
2. Return to the login screen.
3. Enter the new user's email and temporary password.
4. ForgeIQ displays **Set your new password**.
5. Enter the temporary password, then enter and confirm a new password.
6. Use at least 12 characters with letters and numbers.
7. Continue into ForgeIQ.

The UI and backend now use the new user's server-assigned roles/permissions. There is no role-switch dropdown.

### Step 5 — Manage the account later

In **Users & access**, an authorized manager can:

- View users, roles, active status, password-change requirement and last login.
- Change the user's name.
- Change assigned roles.
- Activate/deactivate the account.
- Reset another user's password (a new one-time password is shown).

Accounts are deactivated rather than deleted so historical orders, invoices, movements and audit events keep their actor references. The system prevents removing/deactivating the final active Owner/Administrator account. A user cannot deactivate their own account through this screen.

---

## 12. How to add a genuinely new/custom role

**Important distinction:** the current Users & access screen creates users and assigns the five built-in roles. It does not provide a runtime role designer or a form to create arbitrary new roles. A genuinely new role must first be added to the permission catalogue in source code, seeded into PostgreSQL, and then made selectable in the UI.

Example: adding a `storekeeper` role.

### Step 1 — Add the role key and definition

Open:

```text
apps/api/src/modules/auth/permissions.ts
```

Add `storekeeper` to `ROLE_KEYS`:

```ts
export const ROLE_KEYS = [
  'salesman',
  'admin',
  'production',
  'auditor',
  'owner',
  'storekeeper',
] as const;
```

Add the definition:

```ts
storekeeper: {
  label: 'Storekeeper',
  description: 'Receives materials and performs permitted inventory operations.',
},
```

### Step 2 — Define the role's permissions

In the same file, add a `storekeeper` entry to `ROLE_PERMISSIONS`.

Example least-privilege mapping:

```ts
storekeeper: [
  'dashboard:read',
  'masters:read',
  'units:read',
  'purchases:read',
  'purchases:create',
  'purchases:receive',
  'purchases:post',
  'inventory:read',
  'inventory:adjust',
  'reports:read',
],
```

Only grant permissions that are required for the job. Existing permissions are defined in `PERMISSION_DEFINITIONS`. If a genuinely new permission is needed, add it to that catalogue and enforce it with `requirePermission()` or `requireAnyPermission()` on the relevant backend route. Hiding a button in React is not sufficient authorization.

**Role elevation safeguard:** `canGrantRoles()` currently prevents Factory Admin from assigning the built-in `admin` and `owner` roles. If a new role receives sensitive permissions (for example `users:manage`, `settings:manage`, `audit:reconcile` or invoice/production posting rights), review and update role-grant policy so only the intended higher-trust role can assign it. Do not create a powerful custom role that an ordinary Admin can grant to themselves or others.

### Step 3 — Add the display label in the frontend

Update the role label maps in:

```text
src/App.tsx
src/pages/Identity.tsx
```

Add:

```ts
storekeeper: 'Storekeeper',
```

In `src/pages/Identity.tsx`, add `storekeeper` to `ALL_ROLES` so the account-creation and role-edit forms can display it. If you add role-specific explanatory cards, update that rendering logic too.

### Step 4 — Seed the new role and its permission mappings

From the repository root:

```powershell
npm run db:seed
```

The seed process upserts role definitions and permission definitions, then synchronizes each role's `role_permissions` rows from `ROLE_PERMISSIONS`.

Do not drop tables or reset the database. Adding a role should not require deleting existing user accounts or transactions.

### Step 5 — Create a user for the new role

1. Sign in as an Owner (or a role allowed to grant this new role under the updated policy).
2. Open **Users & access**.
3. Create a user and select **Storekeeper**.
4. Copy the generated temporary password.
5. Sign out and log in with the new user's email and temporary password.
6. Complete the forced password change.
7. Verify the new sidebar and API permissions.

### Step 6 — Test the custom role

- Confirm every intended navigation entry appears.
- Confirm each intended action succeeds.
- Attempt direct API access to forbidden endpoints and verify HTTP `403`.
- Add unit tests for the new role's allowed and denied permissions.
- Run `npm run test:api`, `npm run build:api` and `npm run build`.

### What is not supported yet

Custom role creation and permission editing are not yet available as a live UI feature. The current supported workflow is to add a role in code, seed it, and then assign users to it through Users & access.

---

## 13. Role permissions and what each judge can test

The current permissions are assigned on the server and returned by `/api/auth/me`. The sidebar uses those permissions to show relevant pages. API middleware independently checks every protected endpoint.

| Role | Intended responsibility | Main areas available |
|---|---|---|
| Salesman | Capture customer orders and see own order status | Overview and Orders; assigned customers only; offline order queue |
| Factory Admin | Run day-to-day factory administration | Orders, approval, billing/dispatch, payments, purchases, masters, units, inventory, production, costing, planning, reports, audit, settings and operational user management |
| Production Supervisor | Run manufacturing and manage materials | Masters read, units read, inventory/adjustments, BOM, production runs/posting, exception investigation, costing, planning, reports, assistant and benchmark |
| Accountant / Auditor | Inspect posted financial and operational evidence | Read-only purchases, billing, inventory, production, costing, reports, reconciliation evidence and audit events; assistant is advisory |
| Owner | Review factory performance and administer configuration/users | Broad dashboards/read access, settings, user management, master maintenance, audit reconciliation, production exception review, planning, costing and selected finance actions |

### Permission notes

- **Salesman:** `orders:read:own`; the server scopes list/detail access to that salesman. A salesman cannot approve orders or access another salesperson's records.
- **Factory Admin:** can manage operational accounts but cannot grant the `admin` or `owner` roles. Admin can approve orders, create invoices, dispatch, process purchase receipts and perform the other permissions listed in `ROLE_PERMISSIONS.admin`.
- **Production:** can post production and investigate production exceptions, but does not receive billing/payment administration permissions.
- **Auditor:** has read permissions for evidence and reports. The auditor cannot create stock adjustments, post production, issue invoices, dispatch, receive payments or generate reconciliations.
- **Owner:** can manage users and factory settings, review/acknowledge production exceptions and generate reconciliations. In the current permission map, Owner does not automatically receive every operational posting permission (for example, `orders:approve`, `invoices:create`, `dispatch:create` or `production:post`). Use an authorized operational account for those actions.
- **Multiple roles:** permissions are combined. Avoid granting overlapping roles just to make a page appear; assign the minimum roles that represent the user's responsibilities.

The definitive mapping is in `apps/api/src/modules/auth/permissions.ts`. If the table and source differ after a code change, the source permission map and server response are authoritative.

---

## 14. End-to-end judge walkthrough

This walkthrough lets a judge explore the application in a sensible order. Use a fresh demo database if you intend to post/reverse transactions.

### A. Owner — initial inspection

1. Sign in as `judge.owner@forgeiq.test`.
2. Confirm the account label shows Owner.
3. Open Overview and inspect the role-scoped dashboard.
4. Open Users & access and inspect the five demo accounts.
5. Open Master data and inspect products, variants, customers, suppliers and price lists.
6. Open Units & measurements and inspect kg/g, litre/ml and count conversions.
7. Open Settings and inspect factory identity, tax configuration, invoice numbering, variance tolerance, costing method and reorder levels.
8. Open Audit trail and inspect user/security and business event history.

### B. Factory Admin — purchasing and sales administration

1. Sign out and sign in as `judge.admin@forgeiq.test`.
2. Open Purchases and create a draft supplier purchase.
3. Add Flour, quantity 60 kg, rate ₹45/kg.
4. Save the draft. Confirm stock has not changed.
5. Record the actual received quantity and save the receipt. Confirm stock is still unchanged until posting.
6. Post the receipt. Confirm flour stock increases from 100 kg to 160 kg.
7. Open Orders. Inspect the order queue and customer assignment panel.
8. Assign Retailer A and, for the full scenario, Distributor B to a salesman account.
9. When a submitted order is available, approve or reject it and inspect the status/reservation result.
10. For an approved order, create the invoice, inspect its tax lines and then record dispatch separately.
11. Open Payments & receivables, record/allocate a receipt and inspect outstanding balances.

### C. Salesman — mobile order capture

1. Sign out and sign in as `judge.salesman@forgeiq.test`.
2. Confirm only the salesperson's order workflow is available.
3. Open Orders and inspect the assigned customer list.
4. Create an order for an assigned customer and add one or more product lines.
5. Submit while online. It should appear as submitted/awaiting factory action, not approved.
6. Inspect own orders. Verify that another salesman's orders are not visible.
7. For offline testing, use the production build/preview PWA workflow in Section 17.

### D. Production Supervisor — manufacture finished goods

1. Sign out and sign in as `judge.production@forgeiq.test`.
2. Open Inventory and inspect on-hand, reserved and available stock.
3. Open BOM management and inspect the active Murukku 200 g BOM.
4. If appropriate, create a draft BOM version, adjust components, inspect it and activate it. Do not edit an active BOM directly.
5. Open Production runs and create a run using the active BOM.
6. Enter actual material consumption and output.
7. Post the run and inspect the material issues, finished-goods receipt and generated exceptions.
8. Open Production intelligence, add a supervisor explanation to an exception and inspect its history.
9. Open Costing and calculate the cost snapshot for the posted run.
10. Open Planning and generate a recommendation. Confirm it does not itself create a production run or change stock.

### E. Accountant / Auditor — inspect evidence

1. Sign out and sign in as `judge.auditor@forgeiq.test`.
2. Open GST billing, payments/receivables, reports, inventory, production and audit evidence.
3. Inspect an invoice and verify taxable value, tax split and total.
4. Inspect a customer statement and ageing buckets.
5. Open a stock movement and trace it back to its source transaction.
6. Inspect a production-cost snapshot and exception history.
7. Inspect existing reconciliation runs and source evidence.
8. Attempt a write action such as posting an adjustment, creating an invoice or generating a reconciliation. The backend should reject unauthorized operations.

### F. AI assistant — optional advisory demonstration

1. Sign in as a role with `assistant:use`.
2. Ask a question such as: “Why does this production run have a yield variance?”
3. Inspect the returned facts and source IDs.
4. Confirm the response distinguishes recorded facts from suggestions.
5. With `AI_PROVIDER=disabled`, the deterministic evidence summary should work without an OpenAI key.
6. If the live provider is configured, test a factual question and verify citations/source IDs. Do not expect the assistant to post or modify any transaction.

---

## 15. Mandatory benchmark scenario

The benchmark is the supplied NIT scenario. Use the seeded master data and preserve the stated inputs. The 200 g benchmark BOM is one batch of:

| Component | Standard per batch |
|---|---:|
| Flour | 40 kg |
| Cooking oil | 10 L |
| Spice mix | 1.2 kg |
| 200 g pouches | 200 pieces |
| Cartons (20 packets) | 10 pieces |
| Expected good output | 200 packets |

### Opening balances

| Item | Opening quantity |
|---|---:|
| Flour | 100 kg |
| Cooking oil | 30 L |
| Spice mix | 5 kg |
| Pouches | 500 pieces |
| Cartons | 30 pieces |
| Murukku 200 g finished goods | 50 packets |

### Required sequence

1. Purchase 60 kg flour at ₹45/kg and post the goods receipt.
2. Start one Murukku 200 g production run.
3. Issue 40 kg flour, 10.5 L oil and 1.2 kg spice mix.
4. Consume 194 pouches: 188 good packets and 6 damaged pouches.
5. Record 9 cartons used.
6. Post the run and record 188 good packets.
7. Salesman A submits an order for 150 packets for Retailer A (Tamil Nadu).
8. Admin approves the order, creating a reservation.
9. Create an intra-state GST invoice and dispatch 150 packets.
10. Salesman B submits an order for 120 packets for Distributor B (Karnataka). It should show a 32-packet shortage because 88 packets remain.
11. Record a ₹4,000 payment against Retailer A's ₹7,875 invoice.
12. Add ₹1,200 labour and ₹600 gas/power to the production run's overhead allocation and calculate cost.
13. Generate the reports and reconciliations.

### Expected results

| Check | Expected |
|---|---:|
| Flour after purchase and production | 120 kg |
| Oil closing balance | 19.5 L |
| Pouches closing balance | 306 pieces |
| Finished goods after production | 238 packets |
| Finished goods after dispatch | 88 packets |
| Yield variance | -6% |
| Oil consumption variance | +5% |
| Retailer A taxable value | ₹7,500 |
| CGST | ₹187.50 |
| SGST | ₹187.50 |
| Retailer A invoice total | ₹7,875 |
| Retailer A outstanding after ₹4,000 payment | ₹3,875 |
| Distributor B shortage | 32 packets |
| Illustrative production cost | ₹5,855 |
| Illustrative cost per good packet | Approximately ₹31.14 |

### Calculation notes

- Flour weighted-average rate after purchase: `((100 × ₹42) + (60 × ₹45)) ÷ 160 = ₹43.125/kg`.
- Flour issue cost: `40 × ₹43.125 = ₹1,725`.
- Yield variance: `(188 - 200) / 200 × 100 = -6%`.
- Oil variance: `(10.5 - 10) / 10 × 100 = +5%`.
- Retailer A is in Tamil Nadu, so the exercise invoice splits the 5% GST into 2.5% CGST and 2.5% SGST.
- Distributor B is in Karnataka, so the exercise uses 5% IGST for an interstate sale.
- These are simulated exercise tax settings; ForgeIQ is not connected to GSTN and does not submit official tax returns.

### Packaging-capacity inconsistency (do not silently change it)

The supplied benchmark says 9 cartons were used, and each carton holds 20 packets. That gives 180-packet carton capacity, while the run produces 188 good packets. ForgeIQ preserves the benchmark's 9-carton input and raises a packaging-capacity exception for the discrepancy. Do not change the number of cartons to 10 simply to remove the exception.

### Important note about the benchmark page

The **Benchmark** page in the current application replays the legacy pure-domain demonstration scenario and calculates its displayed assertions. The production, purchase, order, invoice, dispatch, finance and reporting modules also have database-backed services. For judging, demonstrate the live database-backed module workflows above and use the Benchmark page as an additional calculation demonstration; do not describe the legacy benchmark page alone as proof that every database workflow has passed an end-to-end API test.

---

## 16. How to run tests and production builds

Run these commands from the ForgeIQ root.

### Frontend production build

```powershell
npm run build
```

This runs the root TypeScript compiler and then `vite build`.

### Backend production build

```powershell
npm run build:api
```

### API unit tests

```powershell
npm run test:api
```

This executes the Vitest suite configured in `apps/api`.

### All API tests shortcut

```powershell
npm test
```

The root `test` script delegates to `test:api`.

### Preview the production frontend

```powershell
npm run preview
```

Vite preview normally uses `http://localhost:4173`. To test API mutations through preview, change `FRONTEND_ORIGIN` in `apps/api/.env` to `http://localhost:4173`, restart the API and then open the preview URL. Restore `http://localhost:5180` for the normal Vite development server.

### Health check

```text
http://localhost:4000/api/health
```

### Database migration status

Rerun:

```powershell
npm run db:migrate
```

Already applied migration files are skipped. The command prints whether each file was applied or already present.

---

## 17. PWA and offline-order testing

The service worker is intentionally registered only for the production build/preview path, not the Vite development server.

### Test offline behaviour

1. Run the backend as usual.
2. Build the frontend:

   ```powershell
   npm run build
   ```

3. Configure `FRONTEND_ORIGIN=http://localhost:4173` in `apps/api/.env` and restart the backend.
4. Start preview:

   ```powershell
   npm run preview
   ```

5. Open `http://localhost:4173` in a browser that supports service workers.
6. Sign in as the demo salesman while online.
7. Open Orders and wait for the assigned customer/product options to load and cache.
8. Install the PWA if the browser offers an install action (or use the browser's install menu).
9. Use Developer Tools → Network to switch to Offline, or disconnect the network.
10. Create an order. It should be saved in IndexedDB and shown as **pending synchronization**, not approved.
11. Refresh/reopen while offline. The app shell and the salesman order queue should remain available when previously cached.
12. Reconnect. The queue should retry/synchronize when supported; the Orders screen also offers **Sync now**.
13. Confirm the server accepts the order once and records its server order reference.
14. Retry or replay the same idempotency key in a safe test environment. It must not create a duplicate order.

### Offline security boundaries

- Offline mode is a local order-capture feature, not offline access to protected business APIs.
- The cached salesman identity is only a UI/queue aid for a previously authenticated eligible salesman; it is not a password or authorization token.
- Every sync requires a live server session. The API rechecks the customer assignment, active product and current price.
- Local order data lives in the browser profile. Do not use a shared browser profile for multiple people; clear local site data between test users if necessary.
- Background Sync depends on browser support. Manual sync and foreground online-event retries are fallback paths.

---

## 18. Optional AI configuration

AI is optional and disabled by default.

### Deterministic assistant (no API key)

Keep the following settings in `apps/api/.env`:

```env
AI_PROVIDER=disabled
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
```

The assistant uses deterministic, server-generated summaries of authorized evidence. This mode is suitable for judging without an external AI key.

### Enable the OpenAI provider

In `apps/api/.env` only:

```env
AI_PROVIDER=openai
OPENAI_API_KEY=your-private-server-side-key
OPENAI_MODEL=gpt-4o-mini
```

Restart the backend after changing environment variables.

**Never** put `OPENAI_API_KEY` in a `VITE_*` variable, React source, public file, README credential section or Git repository. The API key must remain on the server.

### AI guardrails

- The backend selects from allow-listed evidence queries according to the authenticated user's permissions.
- The model does not receive database credentials or arbitrary SQL access.
- Structured output is validated; unsupported source IDs or numeric claims are rejected/fallback to deterministic evidence.
- AI is advisory and cannot create/approve orders, issue materials, post production, create invoices, dispatch goods, allocate/reverse payments or alter factory settings.
- If the provider is disabled, unavailable or returns invalid output, the deterministic mode remains the fallback.

---

## 19. API overview

All API routes are prefixed with `/api`. The Vite development server proxies `/api` to `http://localhost:4000`.

| Area | Base path | Typical operations |
|---|---|---|
| Health | `/api/health` | Service health |
| Authentication | `/api/auth` | Login, current session, logout, password change |
| User administration | `/api/admin/users` | List/create/update/deactivate users, reset password |
| Audit events | `/api/audit-events` | Read security/business audit events |
| Master data | `/api/masters` | Items, product families/variants, customers, suppliers, price lists |
| Units | `/api/units` | List/create units, conversions and convert quantities |
| Factory settings | `/api/settings` | Read/update settings and inspect setting history |
| Purchases | `/api/purchases` | Draft purchase, receive goods, post receipt |
| Inventory ledger | `/api/inventory-ledger` | Ledger summary and source movement history |
| Inventory | `/api/inventory` | Summary, movements, physical-count adjustments and posting |
| BOM | `/api/boms` | BOM list/create, draft versions, activate version |
| Production | `/api/production` | Runs, post/reverse, exception explanation/acknowledgement |
| Sales orders | `/api/orders` | Options, customer access, create/list/approve/reject orders |
| Billing | `/api/billing` | Invoice list/create, dispatch, credit note |
| Payments | `/api/payments` | Receipts, receivables, statements, reversals |
| Costing | `/api/costing` | Cost snapshots, calculation and evidence |
| Production intelligence | `/api/production-intelligence` | Summary, exceptions and status transitions |
| Reports | `/api/reports` | Dashboard summary and report types |
| Reconciliation | `/api/reconciliations` | List/view/generate reconciliation runs |
| Planning | `/api/planning` | List/view/save planning recommendations |
| Assistant | `/api/assistant` | History, ask and feedback |

The precise request schemas and permission checks are implemented in the route files under `apps/api/src/modules/`.

---

## 20. Security and data-integrity design

### Authentication and sessions

- Email/password authentication.
- Password hashes generated with bcryptjs; plaintext passwords are not stored in PostgreSQL.
- PostgreSQL-backed session storage (`connect-pg-simple`).
- HTTP-only, SameSite=Lax session cookie.
- Session regeneration after successful login to reduce session fixation risk.
- Login rate limiting and temporary lock after repeated incorrect passwords.
- New or reset accounts created through User Management are forced to change their temporary password.
- Password change revokes other active sessions for that user.

### Authorization

- Each API request resolves the active session user from PostgreSQL.
- Route middleware checks required permissions.
- Salesman order access is scoped to the authenticated salesman.
- Auditor receives read-only permissions for posted business evidence.
- Admin cannot grant Admin/Owner roles; Owner is required for elevated role assignment.
- Deactivation preserves historical references; the last active Owner/Administrator cannot be removed.

### Inventory and transaction integrity

- `stock_movements` is append-only at the database level; direct UPDATE/DELETE is blocked.
- Purchases affect stock only when the goods receipt is posted.
- Production posting checks stock and posts issue/output movements in one transaction.
- Order approval reserves finished goods under database locks.
- Dispatch consumes reservations and posts stock movements atomically.
- Duplicate order submissions are protected by a client idempotency UUID and database uniqueness.
- Reconciliation records preserve source/evidence data.

### Financial correctness

- Money is stored in integer paise or exact numeric form.
- Tax is computed in the backend from the configured exercise tax settings.
- Invoice snapshots preserve customer, product, price and tax data used when issued.
- Payments and allocations preserve receipt/reversal evidence.
- Costing snapshots retain valuation inputs and calculations.

### AI safety

AI has no direct write access to the business modules. All business facts originate from backend query functions; model output is validated against authorized evidence.

---

## 21. Repository structure

```text
forgeiq/
├── README.md
├── package.json
├── package-lock.json
├── vite.config.ts
├── tsconfig.json
├── tailwind.config.js
├── postcss.config.js
├── docker-compose.yml              # Optional local PostgreSQL service
│
├── public/
│   ├── forgeiq-icon.svg
│   ├── manifest.webmanifest
│   ├── sw.js                       # PWA service worker
│   └── icons/
│
├── src/
│   ├── main.tsx                    # React entry point/providers
│   ├── App.tsx                     # Protected shell and permission-based navigation
│   ├── index.css
│   ├── components/ui.tsx           # Reusable UI components
│   ├── lib/
│   │   ├── api.ts                  # Fetch wrapper and API errors
│   │   ├── auth.tsx                # Authentication/session context
│   │   ├── domain.ts               # Legacy pure-domain benchmark/demo functions
│   │   ├── offline-orders.ts       # IndexedDB queue and sync helpers
│   │   ├── store.tsx               # Legacy demo state context
│   │   └── utils.ts                # Formatting/class/CSV utilities
│   └── pages/
│       ├── Identity.tsx            # Login, password change and user management
│       ├── Foundation.tsx          # Masters, units, settings, purchases
│       ├── Operations.tsx          # Inventory, BOM, production, orders, billing
│       ├── Finance.tsx             # Payments and costing
│       ├── Insight.tsx             # Reports, audit and production intelligence
│       ├── Advanced.tsx            # Planning and AI assistant
│       ├── Overview.tsx            # Dashboard and legacy benchmark page
│       ├── Sales.tsx               # Legacy prototype screen retained in source
│       └── Ops.tsx                 # Legacy prototype screen retained in source
│
├── apps/api/
│   ├── package.json
│   ├── .env.example               # Copy to .env; never commit .env
│   ├── drizzle.config.ts
│   ├── migrations/                # Numbered PostgreSQL SQL migrations
│   └── src/
│       ├── app.ts                  # Express middleware/router setup
│       ├── server.ts               # API server entry point
│       ├── config/env.ts           # Validated environment configuration
│       ├── db/                     # Drizzle schema, pool, migrations and seeders
│       ├── middleware/             # Authentication, permission and error handlers
│       └── modules/                # Domain-specific API routes and services
│
└── docs/
    ├── IMPLEMENTATION_VALIDATION.md
    ├── MODULE_01_AUTHENTICATION_AND_RBAC.md
    ├── MODULES_02_03_04_05.md
    ├── MODULES_06_07_08_09_10.md
    ├── MODULES_10_11_12_13_14_15.md
    └── MODULES_16_17_18.md
```

The `src/lib/domain.ts`, `src/lib/store.tsx`, and older prototype pages are retained for the pure-domain benchmark/legacy demo path. Current operational modules use backend APIs, but not every historical prototype component has been removed. See the limitations section before claiming every old screen is database-backed.

---

## 22. Troubleshooting

### `docker` is not recognized

Docker is optional when using Neon. Do not run `docker compose up` if you are using Neon. Configure `DATABASE_URL` with your Neon connection string instead.

### `DATABASE_URL is required`

- Confirm `apps/api/.env` exists.
- Confirm it is in `apps/api/`, not the repository root.
- Confirm `DATABASE_URL` has a complete PostgreSQL connection string.
- Restart the API terminal after editing `.env`.

### Neon SSL/connection error

- Re-copy the connection string from the correct Neon project/branch.
- Preserve `sslmode=require`.
- Confirm the database is not suspended/unavailable and the credentials are valid.
- Use the pooled connection string for the Node API when available.

### Browser shows CORS / `Request origin is not allowed`

The `FRONTEND_ORIGIN` value must exactly match the browser origin.

For Vite development:

```env
FRONTEND_ORIGIN=http://localhost:5180
```

Restart the API after changing it. Do not add a trailing slash unless the origin actually uses one.

### Frontend says API unavailable / `Failed to fetch`

1. Confirm the API terminal is running.
2. Open `http://localhost:4000/api/health`.
3. Confirm the frontend is opened at `http://localhost:5180`.
4. Confirm the Vite proxy in `vite.config.ts` points to `http://localhost:4000`.
5. Inspect the browser Network tab and API terminal for the underlying error.

### `SESSION_SECRET must contain at least 32 characters`

Set a unique random `SESSION_SECRET` of at least 32 characters in `apps/api/.env`, then restart the API.

### `ADMIN_NAME`, `ADMIN_EMAIL` or `ADMIN_PASSWORD` is missing

These are required for `npm run db:bootstrap-admin`. Add them to `apps/api/.env`. The password must be at least 12 characters and include letters and numbers.

### Demo account seeding says remote password is missing

For Neon/non-local databases, define all five distinct values:

- `DEMO_SALESMAN_PASSWORD`
- `DEMO_ADMIN_PASSWORD`
- `DEMO_PRODUCTION_PASSWORD`
- `DEMO_AUDITOR_PASSWORD`
- `DEMO_OWNER_PASSWORD`

Each must satisfy the password-strength requirement. Then rerun `npm run db:seed-demo-users`.

### Demo seeder says Retailer A is missing

Run, in order:

```powershell
npm run db:migrate
npm run db:seed
npm run db:seed-demo-users
```

### Login succeeds but a user sees very few pages

That is expected when the user's role has few permissions. Confirm the user's roles in **Users & access** and inspect the permission mapping in `apps/api/src/modules/auth/permissions.ts`. Log out and back in after changing assigned roles so the browser loads the new session permissions.

### User receives `403` Forbidden

The authenticated user does not have the permission required by that endpoint. Do not remove the API permission check just to make the UI work. Confirm the role assignment and the specific server permission required by the route.

### User receives `401` Unauthorized

The session may have expired, the account may be inactive, or the browser may not be sending the session cookie. Sign in again and inspect the API Network request. Use the same hostname consistently (`localhost`, not a mixture of `localhost` and `127.0.0.1`).

### PWA install/offline features do not appear in `npm run dev`

The service worker intentionally registers only in the production build/preview path. Run:

```powershell
npm run build
npm run preview
```

Then open the preview origin. Also confirm the browser supports service workers and that the app has been loaded online once to cache its shell/catalogue.

### AI assistant returns deterministic summaries

This is expected when `AI_PROVIDER=disabled`, the OpenAI key is missing/invalid, or provider output fails validation. To enable live AI, configure `AI_PROVIDER=openai` and `OPENAI_API_KEY` in `apps/api/.env`, then restart the API.

### Build or test failure

Capture the complete terminal output. Do not delete lock files or run `npm audit fix --force` as a first response. Check Node/npm versions, install dependencies from the lock files, then run `npm run build`, `npm run build:api` and `npm run test:api` separately to isolate the issue.

---

## 23. Known limitations and honest implementation boundaries

ForgeIQ is a competition project. The following limitations should be visible to judges and should not be misrepresented as completed capabilities.

1. **No GSTN integration:** GST rates and invoice behaviour are configurable exercise/demo logic. ForgeIQ does not file returns or connect to government tax systems.
2. **Invoice PDF:** invoice print uses the browser print/Save as PDF experience. A server-generated PDF binary service is not implemented.
3. **Returns after dispatch:** a credit note after dispatch signals that inspection/accepted-return receipt is needed. A complete customer-return inspection and stock-restoration workflow is not yet implemented.
4. **Purchase partial receipts:** the current purchase workflow supports one goods receipt per purchase; split deliveries/backorders are not implemented.
5. **Ageing policy:** receivables ageing currently uses invoice date because due dates/customer credit terms are not yet defined in the benchmark.
6. **Historical stock as-of date:** stock reports show current ledger-derived balances. Date filters narrow movement history but do not reconstruct every item's historical balance at a past date.
7. **Costing and reversals:** costing snapshots are immutable. Revaluation of historical inventory cost layers after reversal-heavy production scenarios requires further review.
8. **Legacy prototype code:** `src/lib/domain.ts`, `src/lib/store.tsx` and old prototype pages remain for the local pure-domain benchmark/demo. The current operational modules use backend services, but the legacy code should not be described as a fully database-backed workflow.
9. **Benchmark runner:** the current Benchmark page is an in-app pure-domain scenario. A single root `npm run benchmark` command that runs the entire DB-backed purchase-to-report journey is not included in the current root scripts.
10. **Email and MFA:** no email invitations, email password-reset flow, MFA or SSO are implemented. User creation/reset displays a one-time temporary password to the authorized administrator.
11. **Custom role designer:** users can be assigned existing roles through the UI. New role definitions and permissions currently require source-code updates and reseeding, as described in Section 12.
12. **Offline limitations:** offline capture applies to eligible salesman orders only. Protected API actions, approvals and dispatches require an active server session. Background Sync availability depends on the browser.
13. **AI evidence scope:** current AI evidence queries are intentionally limited to permitted production, inventory and receivables data. Unsupported source/numeric claims fall back to deterministic output.
14. **Verification:** the included validation record documents source-level checks completed during preparation and the checks that still need to be run in the judge/developer environment. Always run the build, tests and Neon workflow locally before submission.

---

## 24. What judges should evaluate

A judge can evaluate ForgeIQ across these areas:

### Business workflow correctness

- Does a posted purchase increase stock exactly once?
- Does production consume the correct BOM components and add good finished goods?
- Do production exceptions match actual-versus-standard calculations?
- Does order approval reserve stock?
- Does dispatch consume the reservation and stock exactly once?
- Does the invoice tax split match the customer's state in the exercise?
- Do payment allocations and reversals reconcile to outstanding balances?

### Data integrity and auditability

- Can a stock balance be traced to opening/receipt/issue/dispatch movements?
- Are posted movements protected from silent edits/deletion?
- Are production and dispatch postings atomic?
- Are user actions and important status transitions recorded?
- Can reconciliation identify discrepancies without silently changing source records?

### Security and role separation

- Do all five roles sign in through the same login screen?
- Does the navigation change by role?
- Does the backend reject unauthorized direct API calls?
- Can the salesman access only assigned customers and own orders?
- Is the auditor read-only for business transactions?
- Can only an Owner grant Owner/Admin access?

### Practical usability

- Can a salesman create an order quickly on a small screen?
- Is offline status clear?
- Does the offline queue clearly distinguish local pending orders from server-accepted orders?
- Are forms understandable and errors actionable?
- Can a judge inspect the dashboard, reports and source evidence without guessing?

### Engineering quality

- Are services separated by business module?
- Are database constraints and transactions used for critical postings?
- Are money and quantity precision handled deliberately?
- Are permissions checked on the server?
- Are benchmark and unit tests repeatable?
- Are assumptions and limitations documented?

---

## 25. Competition submission checklist

The project blueprint describes the following competition deliverables. Use this checklist before sharing the repository with judges.

### Repository

- [ ] Public Git repository contains the source code, frontend/backend package manifests and lock files.
- [ ] Numbered database migrations are committed.
- [ ] Seed scripts and benchmark data are committed.
- [ ] Unit/API tests and test instructions are committed.
- [ ] `README.md` explains setup, roles, workflows, assumptions and known limitations.
- [ ] No `.env`, Neon connection string, session secret, password or OpenAI API key is committed.

### Short technical design note (recommended maximum: 2 pages)

Prepare a separate concise design note with:

1. Architecture diagram: React/Vite → Express → PostgreSQL/Drizzle.
2. ER/data model overview: users/roles, masters, BOM, purchases, stock movements, production, orders, invoices, payments, costing and audit.
3. Stock posting explanation: source transaction → database transaction → append-only movement rows → derived balance.
4. Production explanation: active BOM snapshot → actual consumption/output → variance → exceptions.
5. Costing method and precision decisions, including integer paise and how weighted-average rates are retained.
6. RBAC and audit controls.
7. Assumptions and known limitations (GST simulation, return workflow, browser PDF, ageing policy, etc.).

### Demo video (target maximum: 8 minutes)

Suggested sequence:

| Time | Demonstration |
|---|---|
| 0:00–0:40 | Problem statement and what ForgeIQ connects |
| 0:40–1:20 | Login and role-based navigation; show Owner/Admin/Salesman/Production/Auditor distinction |
| 1:20–2:10 | Purchase 60 kg flour and show receipt posting/stock ledger |
| 2:10–3:10 | BOM and production run; show actual consumption, 188 good packets and variance exceptions |
| 3:10–4:15 | Salesman order, Admin approval/reservation, GST invoice and separate dispatch |
| 4:15–5:00 | Payment allocation, outstanding receivable and costing |
| 5:00–6:00 | Reports, reconciliation evidence and audit trail |
| 6:00–6:50 | Offline order queue and smart production planning |
| 6:50–7:35 | AI assistant with verified source evidence (or deterministic mode) |
| 7:35–8:00 | Benchmark results, security principle and known limitations |

Use a fresh disposable judge database for the recording so the numbers and workflow begin from the seeded opening balances. Do not record a real database password, session secret or private API key.

### Judge run instructions

- [ ] The judge has a complete local run procedure (Neon setup or optional Docker PostgreSQL).
- [ ] All five demo emails/passwords are present in the README and match the configured demo seeder.
- [ ] `npm run db:migrate`, `npm run db:seed`, `npm run db:bootstrap-admin` and `npm run db:seed-demo-users` have been tested on a fresh disposable database.
- [ ] Frontend and backend start in separate terminals.
- [ ] `http://localhost:5180` and `/api/health` work.
- [ ] One account per role has been used to verify the correct navigation and permissions.
- [ ] The benchmark scenario is reproducible and deviations are documented.

### Database isolation for multiple judges

Do not give multiple judges a shared writable demo database unless shared data is deliberately part of the evaluation. One judge can approve orders, dispatch stock, post adjustments or reverse payments that change what another judge sees. Prefer a separate Neon branch/database for each judge or for each clean evaluation session. The demo seeder creates accounts and opening master/stock data; it does not reset previously posted transactions.

---

## 26. Developer workflow

### Start development

Terminal 1 — backend:

```powershell
npm run dev:api
```

Terminal 2 — frontend:

```powershell
npm run dev
```

### Before committing changes

```powershell
npm run build
npm run build:api
npm run test:api
```

### Adding a new API module

1. Define the required database records/relationships.
2. Add a numbered SQL migration for schema changes.
3. Add typed Drizzle schema definitions where appropriate.
4. Add a domain/service layer containing deterministic business rules.
5. Add Zod request validation.
6. Add Express routes and server-side permission middleware.
7. Write service/API tests for success, invalid, duplicate, permission and boundary cases.
8. Add the frontend screen and call the API through `src/lib/api.ts`.
9. Add navigation visibility based on server-returned permissions.
10. Update this README and the relevant module implementation note.

### Working with the database

- Use a disposable Neon branch for schema or destructive testing.
- Never edit a previously applied migration that has already been used by another environment; add a new migration instead.
- Keep seed scripts idempotent.
- Never commit `.env`, database URLs, session secrets or AI keys.
- Preserve source references and audit evidence for posted transactions.

### Project documentation

For module-specific implementation and validation detail, see the `docs/` directory. Update `README.md` whenever a command, role, required environment variable, judge demo flow or important limitation changes.

---

## Competition note

The five `judge.*@forgeiq.test` accounts and their published passwords are disposable demo credentials for a dedicated competition database. They demonstrate the role-based experience with the same login/session/permission flow used by normal accounts. In a real factory deployment, an authorized administrator or Owner creates each employee's account, assigns the appropriate role(s), and securely provides a temporary password. The employee changes that password at first login. The demo accounts are not intended for a production environment.

**Thank you for evaluating ForgeIQ.**
