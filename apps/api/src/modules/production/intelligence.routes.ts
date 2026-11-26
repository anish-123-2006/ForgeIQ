import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { getProductionIntelligenceSummary, listProductionExceptions, transitionProductionException } from './intelligence.service.js';

export const intelligenceRouter = Router();
intelligenceRouter.use(requireAuth);
const uuid = z.string().uuid();
intelligenceRouter.get('/summary', requireAnyPermission('production:read','production:manage'), asyncHandler(async (_req,res)=>res.json(await getProductionIntelligenceSummary())));
intelligenceRouter.get('/exceptions', requireAnyPermission('production:read','production:manage'), asyncHandler(async (req,res)=>{
  const status = req.query.status ? z.enum(['open','under_review','explained','acknowledged','closed']).parse(req.query.status) : undefined;
  const type = req.query.type ? z.string().max(80).parse(req.query.type) : undefined;
  res.json({exceptions:await listProductionExceptions({status,type})});
}));
intelligenceRouter.post('/exceptions/:id/transitions', asyncHandler(async (req,res)=>{
  const input=z.object({action:z.enum(['start_review','explain','acknowledge','close']),reason:z.string().max(2000).optional(),
    reasonCode:z.string().max(40).optional(),followUpAction:z.string().max(2000).optional()}).parse(req.body);
  if(input.action==='acknowledge'||input.action==='close'){
    if(!req.authUser) return res.status(401).json({error:'Authentication required.'});
    if(!req.authUser.permissions.includes('production:review')) return res.status(403).json({error:'You do not have permission to review production exceptions.'});
  } else {
    if(!req.authUser) return res.status(401).json({error:'Authentication required.'});
    if(!req.authUser.permissions.includes('production:investigate')) return res.status(403).json({error:'You do not have permission to investigate production exceptions.'});
  }
  res.json({exception:await transitionProductionException(req.authUser!.id,uuid.parse(req.params.id),input)});
}));
