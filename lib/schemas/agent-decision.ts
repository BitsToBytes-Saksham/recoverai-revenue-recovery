import { z } from "zod";

import { CONTACT_STRATEGIES, DECISION_PRIORITIES, SUPPORTED_ACTIONS } from "@/lib/domain/enums";

const boundedText = z.string().trim().min(1).max(240);

export const agentDecisionSchema = z.object({
  recoverabilityScore: z.number().min(0).max(1),
  priority: z.enum(DECISION_PRIORITIES),
  recommendedAction: z.enum(SUPPORTED_ACTIONS),
  contactStrategy: z.enum(CONTACT_STRATEGIES),
  requiresHumanApproval: z.boolean(),
  confidence: z.number().min(0).max(1),
  reasonCodes: z.array(boundedText).max(8),
  evidenceFields: z.array(boundedText).max(12),
  missingInformation: z.array(boundedText).max(8),
  explanation: z.string().trim().min(1).max(500),
  alternatives: z.array(z.object({
    action: z.enum(SUPPORTED_ACTIONS),
    rejectedBecause: z.array(boundedText).max(4)
  }).strict()).max(4)
}).strict();

export type AgentDecision = z.infer<typeof agentDecisionSchema>;

export const agentDecisionJsonSchema = {
  type: "object",
  properties: {
    recoverabilityScore: { type: "number" },
    priority: { type: "string", enum: DECISION_PRIORITIES },
    recommendedAction: { type: "string", enum: SUPPORTED_ACTIONS },
    contactStrategy: { type: "string", enum: CONTACT_STRATEGIES },
    requiresHumanApproval: { type: "boolean" },
    confidence: { type: "number" },
    reasonCodes: { type: "array", items: { type: "string" } },
    evidenceFields: { type: "array", items: { type: "string" } },
    missingInformation: { type: "array", items: { type: "string" } },
    explanation: { type: "string" },
    alternatives: {
      type: "array",
      items: {
        type: "object",
        properties: {
          action: { type: "string", enum: SUPPORTED_ACTIONS },
          rejectedBecause: { type: "array", items: { type: "string" } }
        },
        required: ["action", "rejectedBecause"],
        additionalProperties: false
      }
    }
  },
  required: [
    "recoverabilityScore",
    "priority",
    "recommendedAction",
    "contactStrategy",
    "requiresHumanApproval",
    "confidence",
    "reasonCodes",
    "evidenceFields",
    "missingInformation",
    "explanation",
    "alternatives"
  ],
  additionalProperties: false
} as const;
