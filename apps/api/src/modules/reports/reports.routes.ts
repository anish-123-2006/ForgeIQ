import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { getDashboardSummary, getReport } from './reports.service.js';

export const reportsRouter = Router();
reportsRouter.use(requireAuth);
const dateQuery = z.object({ from: z.string().date().optional(), to: z.string().date().optional() }).refine((v)=>!v.from||!v.to||v.from<=v.to,{message:'from date must not be after to date'});
const typeSchema = z.enum(['sales','gst','purchases','stock','production','costing','collections','receivables']);
reportsRouter.get('/summary', requirePermission('dashboard:read'), asyncHandler(async (req,res)=>{
  const dates=dateQuery.parse({from:req.query.from,to:req.query.to});
  const permissions=req.authUser!.permissions;
  const summary=await getDashboardSummary(dates.from,dates.to,req.authUser!.id,permissions);
  // Keep role dashboards useful without leaking finance or purchasing totals
  // to production users who only have stock/production/costing scope.
  res.json({
    stock: permissions.includes('inventory:read') ? summary.stock : null,
    stockItems: permissions.includes('inventory:read') ? summary.stockItems : null,
    exceptions: permissions.includes('production:read') ? summary.exceptions : null,
    sales: permissions.includes('billing:read') ? summary.sales : null,
    receivables: permissions.includes('billing:read') ? summary.receivables : null,
    collections: permissions.includes('billing:read') ? summary.collections : null,
    orders: permissions.includes('orders:read:any') || permissions.includes('orders:read:own') ? summary.orders : null,
  });
}));
reportsRouter.get('/:type', requirePermission('reports:read'), asyncHandler(async (req,res)=>{
  const type=typeSchema.parse(req.params.type);
  const requiredPermission:Record<typeof type,string>={
    sales:'billing:read',gst:'billing:read',purchases:'purchases:read',stock:'inventory:read',
    production:'production:read',costing:'costing:read',collections:'billing:read',receivables:'billing:read',
  };
  if(!req.authUser!.permissions.includes(requiredPermission[type])){
    return res.status(403).json({error:'This report is outside your role access.'});
  }
  const dates=dateQuery.parse({from:req.query.from,to:req.query.to});
  return res.json(await getReport(type,dates.from,dates.to));
}));
