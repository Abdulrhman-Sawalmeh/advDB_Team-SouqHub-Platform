import type { Prisma } from "../generated/prisma/client";
import type { admin_audit_log_target_type } from "../generated/prisma/enums";
import { logEvent } from "../observability/logger";

export type AuditEntry = {
  adminId: number;
  action: string;
  targetType: admin_audit_log_target_type;
  targetId: number | bigint;
  details?: Prisma.InputJsonObject;
};

// Written in the same transaction as the change it records.
export async function recordAudit(tx: Prisma.TransactionClient, entry: AuditEntry) {
  await tx.admin_audit_log.create({
    data: {
      admin_id: entry.adminId,
      action: entry.action,
      target_type: entry.targetType,
      target_id: BigInt(entry.targetId),
      details: entry.details,
    },
  });
}

// Logged after commit, so Kibana only shows changes that actually happened.
export function logAdminAction(entry: AuditEntry) {
  logEvent("info", "admin.action", {
    admin: {
      id: entry.adminId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId.toString(),
    },
    details: entry.details,
  });
}
