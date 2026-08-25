import { normalizeFailure, type FailureNormalization, type NormalizationCandidate } from "@/lib/normalization/normalize-failure";
import { classifyFailureSemantically, type SemanticClassificationResult } from "@/lib/normalization/semantic-classifier";
import { semanticNormalizationSchema } from "@/lib/schemas/semantic-normalization";

export type SemanticClassifier = (input: {
  failureReasonRaw: string;
  caseType?: string;
  paymentStatus?: string;
}) => Promise<SemanticClassificationResult>;

export async function resolveFailureCategory(
  input: NormalizationCandidate & { paymentStatus?: unknown },
  classifier: SemanticClassifier = classifyFailureSemantically
): Promise<FailureNormalization> {
  const deterministic = normalizeFailure(input);
  if (deterministic.category !== "UNKNOWN_FAILURE" || typeof input.failureReasonRaw !== "string" || input.failureReasonRaw.trim().length === 0) {
    return deterministic;
  }

  const semantic = await classifier({
    failureReasonRaw: input.failureReasonRaw,
    caseType: input.caseType,
    paymentStatus: typeof input.paymentStatus === "string" ? input.paymentStatus : undefined
  });

  const parsedSemantic = semantic.result ? semanticNormalizationSchema.safeParse(semantic.result) : null;
  if (semantic.status === "ACCEPTED" && parsedSemantic?.success) {
    return {
      category: parsedSemantic.data.category,
      source: "AI_SEMANTIC",
      confidence: parsedSemantic.data.confidence,
      evidence: parsedSemantic.data.evidence
    };
  }

  return {
    category: "UNKNOWN_FAILURE",
    source: "UNKNOWN",
    confidence: 0,
    evidence: semantic.evidence
  };
}
