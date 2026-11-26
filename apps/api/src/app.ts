import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { pool } from './db/index.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { auditRouter, usersRouter } from './modules/users/users.routes.js';
import { errorHandler } from './middleware/error-handler.js';
import { mastersRouter } from './modules/masters/masters.routes.js';
import { unitsRouter } from './modules/units/units.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { purchasesRouter, inventoryLedgerRouter } from './modules/purchases/purchases.routes.js';
import { inventoryRouter } from './modules/inventory/inventory.routes.js';
import { bomRouter } from './modules/bom/bom.routes.js';
import { productionRouter } from './modules/production/production.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { billingRouter } from './modules/billing/billing.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { costingRouter } from './modules/costing/costing.routes.js';
import { intelligenceRouter } from './modules/production/intelligence.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { reconciliationRouter } from './modules/reconciliation/reconciliation.routes.js';
import { planningRouter } from './modules/planning/planning.routes.js';
import { assistantRouter } from './modules/assistant/assistant.routes.js';

const app = express();
const PgSessionStore = connectPgSimple(session);

if (env.NODE_ENV === 'production') app.set('trust proxy', 1);

app.use(helmet());
app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'] }));
app.use(express.json({ limit: '1mb' }));

// SameSite=Lax cookies plus a strict Origin allow-list protect browser-based
// state-changing requests from cross-origin form submissions.
app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin && origin !== env.FRONTEND_ORIGIN) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }
  }
  next();
});

app.use(session({
  name: 'forgeiq.sid',
  store: new PgSessionStore({ pool, tableName: 'sessions', createTableIfMissing: true }),
  secret: env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    maxAge: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
    path: '/',
  },
}));

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'forgeiq-api' }));
app.use('/api/auth', authRouter);
app.use('/api/admin/users', usersRouter);
app.use('/api/audit-events', auditRouter);
app.use('/api/masters', mastersRouter);
app.use('/api/units', unitsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/purchases', purchasesRouter);
app.use('/api/inventory-ledger', inventoryLedgerRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/boms', bomRouter);
app.use('/api/production', productionRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/billing', billingRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/costing', costingRouter);
app.use('/api/production-intelligence', intelligenceRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/reconciliations', reconciliationRouter);
app.use('/api/planning', planningRouter);
app.use('/api/assistant', assistantRouter);

app.use((_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use(errorHandler);

export { app };
