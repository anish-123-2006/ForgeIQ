import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { createPayment, getCustomerStatement, listPayments, listReceivables, reversePayment } from './payments.service.js';

export const paymentsRouter = Router();
paymentsRouter.use(requireAuth);
const uuid = z.string().uuid();
const allocation = z.object({ invoiceId: uuid, amountPaise: z.number().int().positive().safe() });
paymentsRouter.get('/', requirePermission('billing:read'), asyncHandler(async (req, res) => {
  const customerId = req.query.customerId ? uuid.parse(req.query.customerId) : undefined;
  res.json({ payments: await listPayments(customerId) });
}));
paymentsRouter.get('/receivables', requirePermission('billing:read'), asyncHandler(async (_req, res) => res.json(await listReceivables())));
paymentsRouter.get('/customers/:customerId/statement', requirePermission('billing:read'), asyncHandler(async (req, res) =>
  res.json(await getCustomerStatement(uuid.parse(req.params.customerId)))));
paymentsRouter.post('/', requirePermission('payments:create'), asyncHandler(async (req, res) => {
  const input = z.object({ customerId: uuid, paymentDate: z.string().date().optional(), amountPaise: z.number().int().positive().safe(),
    paymentMethod: z.enum(['cash','bank_transfer','upi','cheque','card','other']), referenceNumber: z.string().max(120).optional(),
    notes: z.string().max(1000).optional(), allocations: z.array(allocation).max(100).default([]) }).parse(req.body);
  res.status(201).json({ payment: await createPayment(req.authUser!.id, input) });
}));
paymentsRouter.post('/:paymentId/reverse', requirePermission('payments:reverse'), asyncHandler(async (req, res) => {
  const input = z.object({ reason: z.string().trim().min(3).max(2000) }).parse(req.body);
  res.json({ reversal: await reversePayment(req.authUser!.id, uuid.parse(req.params.paymentId), input.reason) });
}));
