import { newId, type Prisma } from '@forgepay/db';
import type { Request } from 'express';

type AuditEntry = {
  action: string;
  actorId?: string;
  merchantId?: string;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonObject;
};

/**
 * Records who did what. Pass a transaction client to save the entry together
 * with the change it describes. Never put secrets or passwords in metadata.
 */
export async function writeAudit(
  db: Pick<Prisma.TransactionClient, 'auditLog'>,
  req: Request,
  entry: AuditEntry,
) {
  await db.auditLog.create({ data: { id: newId('auditLog'), ipAddress: req.ip, ...entry } });
}
