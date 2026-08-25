import { z } from "zod";

import { FAILURE_CATEGORIES } from "@/lib/domain/enums";

export const semanticNormalizationSchema = z.object({
  category: z.enum(FAILURE_CATEGORIES),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string().trim().min(1).max(160)).max(5)
}).strict();

export type SemanticNormalization = z.infer<typeof semanticNormalizationSchema>;

export const SEMANTIC_NORMALIZATION_THRESHOLD = 0.8;

export const semanticNormalizationJsonSchema = {
  type: "object",
  properties: {
    category: { type: "string", enum: FAILURE_CATEGORIES },
    confidence: { type: "number" },
    evidence: { type: "array", items: { type: "string" } }
  },
  required: ["category", "confidence", "evidence"],
  additionalProperties: false
} as const;
