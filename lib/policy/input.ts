import type { PolicyInput } from "@/lib/policy/engine";

type PolicyCase = {
  lifecycleStatus: string;
  contextState: string | null;
  amountPaise: number;
  alreadyPaid: boolean;
  disputeActive: boolean;
  remindersSent: number | null;
  normalizationConfidence: number | null;
  merchant: {
    autoActionThresholdPaise: number;
    contactLimit: number;
    highConfidenceThreshold: number;
    mediumConfidenceThreshold: number;
  };
};

type PolicyDecision = {
  status: string;
  confidence: number;
  recommendedAction: string;
  contactStrategy: string;
  requiresHumanApproval: boolean;
};

export function buildPolicyInput(recoveryCase: PolicyCase, decision: PolicyDecision): PolicyInput {
  return {
    lifecycleStatus: recoveryCase.lifecycleStatus,
    contextState: recoveryCase.contextState,
    amountPaise: recoveryCase.amountPaise,
    alreadyPaid: recoveryCase.alreadyPaid,
    disputeActive: recoveryCase.disputeActive,
    remindersSent: recoveryCase.remindersSent,
    normalizationConfidence: recoveryCase.normalizationConfidence,
    decisionStatus: decision.status,
    decisionConfidence: decision.confidence,
    recommendedAction: decision.recommendedAction,
    contactStrategy: decision.contactStrategy,
    requiresHumanApproval: decision.requiresHumanApproval,
    autoActionThresholdPaise: recoveryCase.merchant.autoActionThresholdPaise,
    contactLimit: recoveryCase.merchant.contactLimit,
    highConfidenceThreshold: recoveryCase.merchant.highConfidenceThreshold,
    mediumConfidenceThreshold: recoveryCase.merchant.mediumConfidenceThreshold
  };
}
