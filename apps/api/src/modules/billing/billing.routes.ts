import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { createDispatch, createInvoice, issueCreditNote, listInvoices } from './billing.service.js';

export const billingRouter=Router();billingRouter.use(requireAuth);const uuid=z.string().uuid();
billingRouter.get('/invoices',requirePermission('billing:read'),asyncHandler(async(_req,res)=>res.json({invoices:await listInvoices()})));
billingRouter.post('/orders/:orderId/invoice',requirePermission('invoices:create'),asyncHandler(async(req,res)=>
  res.status(201).json({invoice:await createInvoice(req.authUser!.id,uuid.parse(req.params.orderId))})));
billingRouter.post('/invoices/:invoiceId/dispatch',requirePermission('dispatch:create'),asyncHandler(async(req,res)=>{
  const input=z.object({notes:z.string().max(1000).optional()}).parse(req.body??{});
  return res.status(201).json({dispatch:await createDispatch(req.authUser!.id,uuid.parse(req.params.invoiceId),input.notes??'')});
}));
billingRouter.post('/invoices/:invoiceId/credit-note',requirePermission('billing:credit'),asyncHandler(async(req,res)=>{
  const input=z.object({reason:z.string().trim().min(3).max(2000)}).parse(req.body);
  return res.status(201).json({creditNote:await issueCreditNote(req.authUser!.id,uuid.parse(req.params.invoiceId),input.reason)});
}));
