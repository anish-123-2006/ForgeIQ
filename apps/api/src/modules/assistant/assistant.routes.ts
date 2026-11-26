import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { askForgeIQ, listAssistantHistory, submitAssistantFeedback } from './assistant.service.js';

export const assistantRouter = Router();
assistantRouter.use(requireAuth, requirePermission('assistant:use'));
const uuid = z.string().uuid();
const assistantAskLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Assistant request limit reached. Please try again later.' },
});
assistantRouter.get('/history', asyncHandler(async (req, res) => {
  res.json({ requests: await listAssistantHistory(req.authUser!.id) });
}));
assistantRouter.post('/ask', assistantAskLimiter, asyncHandler(async (req, res) => {
  const input = z.object({ question: z.string().trim().min(3).max(2000), runId: uuid.optional() }).parse(req.body);
  res.json({ answer: await askForgeIQ(req.authUser!.id, req.authUser!.permissions, input.question, input.runId) });
}));
assistantRouter.post('/:requestId/feedback', requirePermission('assistant:feedback'), asyncHandler(async (req, res) => {
  const input = z.object({ rating: z.enum(['helpful','not_helpful']), comment: z.string().max(1000).optional() }).parse(req.body);
  res.status(201).json({ feedback: await submitAssistantFeedback(req.authUser!.id, uuid.parse(req.params.requestId), input.rating, input.comment ?? '') });
}));
