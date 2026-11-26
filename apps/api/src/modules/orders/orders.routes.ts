import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { approveSalesOrder, createSalesOrder, getOrderOptions, getSalesmanCustomerAssignments, listSalesOrders, rejectSalesOrder, setSalesmanCustomerAssignment } from './orders.service.js';

export const ordersRouter=Router();ordersRouter.use(requireAuth);const uuid=z.string().uuid();
ordersRouter.get('/options',requirePermission('orders:create'),asyncHandler(async(req,res)=>res.json(await getOrderOptions(req.authUser!.id,req.authUser!.permissions))));
ordersRouter.get('/customer-access',requirePermission('orders:customer_assign'),asyncHandler(async(_req,res)=>res.json(await getSalesmanCustomerAssignments())));
ordersRouter.post('/customer-access',requirePermission('orders:customer_assign'),asyncHandler(async(req,res)=>{
  const input=z.object({customerId:uuid,salesmanUserId:uuid,assigned:z.boolean()}).parse(req.body);
  return res.json(await setSalesmanCustomerAssignment(req.authUser!.id,input.customerId,input.salesmanUserId,input.assigned));
}));
ordersRouter.get('/',requireAnyPermission('orders:read:own','orders:read:any'),asyncHandler(async(req,res)=>res.json({orders:await listSalesOrders(req.authUser!.id,req.authUser!.permissions)})));
ordersRouter.post('/',requirePermission('orders:create'),asyncHandler(async(req,res)=>{
  const input=z.object({customerId:uuid,idempotencyKey:uuid,notes:z.string().max(1000).optional(),requiredBy:z.string().date().optional(),offlineCreatedAt:z.string().datetime().optional(),
    offlineClientMetadata:z.record(z.unknown()).optional(),lines:z.array(z.object({productVariantId:uuid,quantity:z.number().int().positive().max(100000)})).min(1).max(50)}).parse(req.body);
  return res.status(201).json({order:await createSalesOrder(req.authUser!.id,req.authUser!.permissions,input)});
}));
ordersRouter.post('/:id/approve',requirePermission('orders:approve'),asyncHandler(async(req,res)=>res.json(await approveSalesOrder(req.authUser!.id,uuid.parse(req.params.id)))));
ordersRouter.post('/:id/reject',requirePermission('orders:approve'),asyncHandler(async(req,res)=>{
  const input=z.object({reason:z.string().trim().min(3).max(1000)}).parse(req.body);
  return res.json(await rejectSalesOrder(req.authUser!.id,uuid.parse(req.params.id),input.reason));
}));
