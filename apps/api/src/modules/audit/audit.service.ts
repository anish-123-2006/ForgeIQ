import { db } from '../../db/index.js';
import { auditEvents } from '../../db/schema.js';

export interface AuditContext {
  actorUserId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

/** Shared audit writer. Future purchasing, production, billing and inventory services should use this. */
export async function writeAuditEvent(event: AuditContext): Promise<void> {
  await db.insert(auditEvents).values({
    actorUserId: event.actorUserId ?? null,
    action: event.action,
    targetType: event.targetType,
    targetId: event.targetId ?? null,
    ipAddress: event.ipAddress ?? null,
    userAgent: event.userAgent ?? null,
    metadata: event.metadata ?? {},
  });
}
