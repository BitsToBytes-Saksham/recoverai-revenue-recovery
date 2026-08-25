import type { Prisma } from "@prisma/client";

export const AUDIT_EVENT_TYPES = [
  "CASE_RECEIVED",
  "VALIDATION_PASSED",
  "NORMALIZATION_COMPLETED",
  "NORMALIZATION_UNKNOWN",
  "CONTRADICTION_DETECTED",
  "CONTEXT_INSUFFICIENT",
  "CASE_READY_FOR_ANALYSIS",
  "AGENT_DECISION_CREATED",
  "POLICY_EVALUATED",
  "POLICY_BLOCKED",
  "POLICY_REQUIRES_APPROVAL",
  "POLICY_SUPPRESSED",
  "POLICY_EXCEPTION",
  "ACTION_PROPOSED",
  "DUPLICATE_ACTION_IGNORED",
  "OPERATOR_ACTION_REQUESTED",
  "DUPLICATE_OPERATOR_ACTION_IGNORED",
  "APPROVAL_REQUESTED",
  "APPROVAL_APPROVED",
  "APPROVAL_MODIFIED",
  "APPROVAL_REJECTED",
  "ACTION_EXECUTION_STARTED",
  "PAYMENT_LINK_CREATED",
  "ACTION_EXECUTION_FAILED",
  "PROVIDER_RECONCILIATION_REQUIRED",
  "PROVIDER_RECONCILED",
  "STATE_TRANSITION"
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

type AuditEventInput = {
  merchantId: string;
  recoveryCaseId: string;
  eventType: AuditEventType;
  actorType?: string;
  message?: string;
  fromState?: string;
  toState?: string;
  metadata?: Record<string, unknown>;
};

export async function writeAuditEvent(tx: Prisma.TransactionClient, input: AuditEventInput) {
  return tx.auditEvent.create({
    data: {
      merchantId: input.merchantId,
      recoveryCaseId: input.recoveryCaseId,
      eventType: input.eventType,
      actorType: input.actorType ?? "SYSTEM",
      message: input.message,
      fromState: input.fromState,
      toState: input.toState,
      metadataJson: input.metadata ? JSON.stringify(input.metadata) : undefined
    }
  });
}
