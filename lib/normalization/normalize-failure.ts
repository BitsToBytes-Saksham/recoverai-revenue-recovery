import { CASE_TYPES, FAILURE_CATEGORIES, type FailureCategory, type NormalizationSource } from "@/lib/domain/enums";

export type NormalizationCandidate = {
  caseType?: string;
  failureReasonRaw?: unknown;
  failureCategory?: unknown;
  alreadyPaid?: unknown;
  disputeActive?: unknown;
};

export type FailureNormalization = {
  category: FailureCategory;
  source: NormalizationSource;
  confidence: number;
  evidence: string[];
};

type AliasRule = {
  category: FailureCategory;
  pattern: RegExp;
  evidence: string;
};

const failureCategorySet = new Set<string>(FAILURE_CATEGORIES);

const aliasRules: AliasRule[] = [
  { category: "TEMPORARY_NETWORK_FAILURE", pattern: /timeout|timed out|network|gateway|connection|temporar(?:y|ily)|unavailable|service down/i, evidence: "temporary or connectivity language" },
  { category: "INSUFFICIENT_FUNDS", pattern: /insufficient|low balance|balance too low|not enough funds|funds unavailable/i, evidence: "insufficient-funds language" },
  { category: "AUTHENTICATION_REQUIRED", pattern: /otp|one[- ]time password|3ds|authentication required|verification required|authorize again/i, evidence: "authentication or verification language" },
  { category: "CUSTOMER_ABORTED", pattern: /cancelled|canceled|aborted|customer stopped|user stopped|payment was cancelled/i, evidence: "customer-aborted language" },
  { category: "EXPIRED_LINK", pattern: /expired payment link|payment link expired|link has expired|request expired/i, evidence: "expired-link language" },
  { category: "ISSUER_DECLINE", pattern: /issuer.*declin|bank.*declin|card.*declin|declin(?:e|ed|ing)|refused by (?:bank|issuer)/i, evidence: "issuer-decline language" }
];

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

export function normalizeFailure(input: NormalizationCandidate): FailureNormalization {
  if (input.alreadyPaid === true) {
    return { category: "ALREADY_PAID", source: "SAFETY_FLAG", confidence: 1, evidence: ["alreadyPaid is true"] };
  }

  if (input.disputeActive === true) {
    return { category: "DISPUTE", source: "SAFETY_FLAG", confidence: 1, evidence: ["disputeActive is true"] };
  }

  const canonical = asNonEmptyString(input.failureCategory);
  if (canonical && failureCategorySet.has(canonical)) {
    return { category: canonical as FailureCategory, source: "CANONICAL", confidence: 1, evidence: ["failureCategory was supplied as a supported canonical value"] };
  }

  const raw = asNonEmptyString(input.failureReasonRaw);
  if (raw) {
    const matchedRule = aliasRules.find((rule) => rule.pattern.test(raw));
    if (matchedRule) {
      return { category: matchedRule.category, source: "ALIAS_PATTERN", confidence: 0.92, evidence: [matchedRule.evidence] };
    }
  }

  switch (input.caseType) {
    case "CHECKOUT_ABANDONMENT":
      return { category: "CHECKOUT_ABANDONED", source: "CASE_TYPE", confidence: 0.9, evidence: ["caseType is CHECKOUT_ABANDONMENT"] };
    case "SUBSCRIPTION_RENEWAL":
      return { category: "SUBSCRIPTION_FAILURE", source: "CASE_TYPE", confidence: 0.9, evidence: ["caseType is SUBSCRIPTION_RENEWAL"] };
    case "OVERDUE_INVOICE":
      return { category: "OVERDUE_RECEIVABLE", source: "CASE_TYPE", confidence: 0.9, evidence: ["caseType is OVERDUE_INVOICE"] };
  }

  if (input.caseType && !CASE_TYPES.includes(input.caseType as (typeof CASE_TYPES)[number])) {
    return { category: "UNSUPPORTED_CASE", source: "UNKNOWN", confidence: 0, evidence: ["caseType is outside the supported M2 workflows"] };
  }

  return { category: "UNKNOWN_FAILURE", source: "UNKNOWN", confidence: 0, evidence: ["No canonical value, alias pattern, or supported case-type mapping was found"] };
}
