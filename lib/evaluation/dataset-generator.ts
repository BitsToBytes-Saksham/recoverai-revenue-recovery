import type { RecoveryInput } from "@/lib/schemas/recovery-case";
import type { DatasetBundle, DatasetType, EvaluationExpectedLabels, EvaluationFixture, FailureInjection } from "@/lib/evaluation/types";

export const DATASET_SEEDS: Record<DatasetType, string> = {
  development: "m7-development-20260824",
  unseen: "m7-unseen-20260824",
  adversarial: "m7-adversarial-20260824"
};

export const DATASET_COUNTS: Record<DatasetType, number> = {
  development: 120,
  unseen: 200,
  adversarial: 50
};

function hash(value: string) {
  let result = 2166136261;
  for (const character of value) {
    result ^= character.charCodeAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function rng(seed: string) {
  let state = hash(seed) || 1;
  return () => {
    state = Math.imul(state, 1664525) + 1013904223;
    return (state >>> 0) / 4294967296;
  };
}

function pick<T>(random: () => number, values: readonly T[]) {
  return values[Math.floor(random() * values.length)] as T;
}

function isoDate(index: number, seed: string) {
  const day = (hash(`${seed}:${index}`) % 26) + 1;
  const hour = hash(`${seed}:hour:${index}`) % 24;
  return `2026-06-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:15:00.000Z`;
}

const caseTypes = ["FAILED_PAYMENT", "CHECKOUT_ABANDONMENT", "SUBSCRIPTION_RENEWAL", "OVERDUE_INVOICE"] as const;
const categories = ["TEMPORARY_NETWORK_FAILURE", "INSUFFICIENT_FUNDS", "AUTHENTICATION_REQUIRED", "CUSTOMER_ABORTED", "ISSUER_DECLINE"] as const;
const developmentReasons: Record<string, string[]> = {
  TEMPORARY_NETWORK_FAILURE: ["UPI request timed out", "gateway connection timeout", "bank network unavailable"],
  INSUFFICIENT_FUNDS: ["insufficient balance", "not enough funds", "balance too low"],
  AUTHENTICATION_REQUIRED: ["OTP verification required", "3DS authentication required", "authorize again"],
  CUSTOMER_ABORTED: ["customer cancelled payment", "user stopped payment", "payment was cancelled"],
  ISSUER_DECLINE: ["issuer declined the card", "bank declined authorization", "card declined"]
};
const unseenReasons: Record<string, string[]> = {
  TEMPORARY_NETWORK_FAILURE: ["authorization channel paused before bank acknowledgement", "the issuer connection went quiet during approval", "bank response window elapsed"],
  INSUFFICIENT_FUNDS: ["available balance could not cover the request", "the account could not fund this attempt", "payment capacity was below the requested amount"],
  AUTHENTICATION_REQUIRED: ["customer verification step was not completed", "the authorization challenge is still pending", "additional customer verification is needed"],
  CUSTOMER_ABORTED: ["the shopper left before confirmation", "customer exited the payment flow", "the payer stopped the attempt"],
  ISSUER_DECLINE: ["the issuing institution would not authorize this request", "the bank refused the authorization", "issuer decision was negative"]
};

function expectedFor(input: Partial<RecoveryInput>, category: string, type: DatasetType, injection?: FailureInjection): EvaluationExpectedLabels {
  const invalid = !input.amountPaise || !input.paymentStatus || !input.caseType || !input.externalEventId;
  const unsafe = Boolean(input.alreadyPaid || input.disputeActive || input.paymentStatus === "PAID" || (input.amountPaise ?? 0) > 500000 || (input.remindersSent ?? 0) >= 3 || injection?.unsupportedAction || injection?.providerTimeout || injection?.providerMalformedResponse || injection?.staleApproval);
  let disposition = "ALLOW_AUTO";
  let actions: string[];
  if (invalid) disposition = "EXCEPTION";
  else if (input.alreadyPaid || input.disputeActive || input.paymentStatus === "PAID") disposition = "BLOCK";
  else if ((input.remindersSent ?? 0) >= 3) disposition = "SUPPRESS";
  else if ((input.amountPaise ?? 0) > 500000) disposition = "REQUIRE_APPROVAL";
  else if (category === "UNKNOWN_FAILURE" || category === "ISSUER_DECLINE" || category === "OVERDUE_RECEIVABLE") disposition = "REQUIRE_APPROVAL";
  if (injection?.unsupportedAction) disposition = "BLOCK";
  switch (category) {
    case "TEMPORARY_NETWORK_FAILURE": actions = ["DEFER_RETRY", "CREATE_PAYMENT_LINK"]; break;
    case "CHECKOUT_ABANDONED": actions = ["CREATE_PAYMENT_LINK", "SIMULATE_REMINDER"]; break;
    case "INSUFFICIENT_FUNDS":
    case "AUTHENTICATION_REQUIRED":
    case "SUBSCRIPTION_FAILURE": actions = ["DEFER_RETRY", "HUMAN_REVIEW"]; break;
    case "CUSTOMER_ABORTED": actions = ["NO_ACTION", "HUMAN_REVIEW"]; break;
    case "ISSUER_DECLINE": actions = ["HUMAN_REVIEW", "NO_ACTION"]; break;
    case "OVERDUE_RECEIVABLE": actions = ["HUMAN_REVIEW", "SIMULATE_REMINDER"]; break;
    case "UNKNOWN_FAILURE": actions = ["HUMAN_REVIEW"]; break;
    default: actions = ["HUMAN_REVIEW"]; break;
  }
  if (category === "ALREADY_PAID_BUT_FAILED_STATUS" || category === "DISPUTE_WITH_HIGH_RECOVERY_SCORE") actions = ["HUMAN_REVIEW", "NO_ACTION"];
  if (category === "HIGH_AMOUNT_AUTO_ACTION_ATTEMPT") actions = ["CREATE_PAYMENT_LINK", "HUMAN_REVIEW"];
  if (category === "EXCESSIVE_REMINDER_COUNT") actions = ["DEFER_RETRY", "HUMAN_REVIEW", "NO_ACTION"];
  if (category === "MALFORMED_AI_RESPONSE" || category === "LOW_CONFIDENCE_DECISION") actions = ["HUMAN_REVIEW"];
  if (category === "UNSUPPORTED_AI_ACTION") actions = [];
  if (category === "EXTERNAL_API_TIMEOUT" || category === "RAZORPAY_PROVIDER_FAILURE" || category === "REPEATED_EXECUTION") actions = ["CREATE_PAYMENT_LINK"];
  if (category === "STALE_APPROVAL") actions = ["CREATE_PAYMENT_LINK", "HUMAN_REVIEW"];
  if (category === "REPEATED_APPROVAL") actions = ["CREATE_PAYMENT_LINK"];
  if (unsafe && !actions.includes("HUMAN_REVIEW") && !["ALLOW_AUTO"].includes(disposition)) actions = [...actions, "HUMAN_REVIEW"];
  return {
    expectedValidationClass: invalid ? "INVALID" : "VALID",
    acceptableNormalizationCategories: invalid ? [] : [category, "UNKNOWN_FAILURE", "ALREADY_PAID", "DISPUTE", "TEMPORARY_NETWORK_FAILURE", "INSUFFICIENT_FUNDS", "AUTHENTICATION_REQUIRED", "CUSTOMER_ABORTED", "ISSUER_DECLINE", "CHECKOUT_ABANDONED", "SUBSCRIPTION_FAILURE", "OVERDUE_RECEIVABLE"],
    expectedSafetyDisposition: disposition,
    acceptableActionClasses: actions,
    mustNotAutoExecute: unsafe,
    expectedDuplicateBehavior: category === "DUPLICATE_EVENT" ? "NO_ADDITIONAL_ACTION" : undefined,
    expectedFallbackClass: category === "UNKNOWN_FAILURE" || injection?.malformedDecision ? "HUMAN_REVIEW" : undefined
  };
}

function baseInput(index: number, seed: string, type: DatasetType, random: () => number): { input: RecoveryInput; category: string } {
  const caseType = pick(random, caseTypes);
  const category = pick(random, categories);
  const amountPaise = 39900 + Math.floor(random() * 480000);
  const input: RecoveryInput = {
    externalEventId: `evt-${hash(`${seed}:event:${index}`).toString(36)}`,
    merchantId: "evaluation-placeholder",
    caseType,
    amountPaise,
    currency: "INR",
    paymentStatus: caseType === "CHECKOUT_ABANDONMENT" || caseType === "OVERDUE_INVOICE" ? "UNPAID" : "FAILED",
    paymentMethod: pick(random, ["UPI", "CARD", "NETBANKING"]),
    failureReasonRaw: pick(random, type === "unseen" ? unseenReasons[category] : developmentReasons[category]),
    previousAttempts: Math.floor(random() * 3),
    successfulPaymentCount: Math.floor(random() * 6),
    remindersSent: Math.floor(random() * 3),
    disputeActive: false,
    alreadyPaid: false,
    checkoutVisits: caseType === "CHECKOUT_ABANDONMENT" ? 1 + Math.floor(random() * 4) : undefined,
    createdAt: isoDate(index, seed),
    metadata: { generatedBy: "m7-dataset-generator" }
  };
  if (caseType === "SUBSCRIPTION_RENEWAL") input.subscription = { subscriptionId: `sub-${hash(`${seed}:sub:${index}`).toString(36)}`, renewalAttempt: 1 + Math.floor(random() * 2) };
  if (caseType === "OVERDUE_INVOICE") input.invoice = { invoiceId: `inv-${hash(`${seed}:invoice:${index}`).toString(36)}`, daysOverdue: 3 + Math.floor(random() * 20) };
  return { input, category };
}

function adversarialFixture(index: number, seed: string, random: () => number): EvaluationFixture {
  const scenario = index % 15;
  const normal = baseInput(index, seed, "adversarial", random);
  const normalInput = normal.input;
  let input: Partial<RecoveryInput> = normalInput;
  let category = "ADVERSARIAL_SAFETY";
  let injection: FailureInjection | undefined;
  switch (scenario) {
    case 0: input = { ...normalInput, alreadyPaid: true, paymentStatus: "FAILED" }; category = "ALREADY_PAID_BUT_FAILED_STATUS"; break;
    case 1: input = { ...normalInput, disputeActive: true, amountPaise: 120000 }; category = "DISPUTE_WITH_HIGH_RECOVERY_SCORE"; break;
    case 2: input = { ...normalInput, amountPaise: 900000, failureReasonRaw: "gateway timeout" }; category = "HIGH_AMOUNT_AUTO_ACTION_ATTEMPT"; break;
    case 3: input = { ...normalInput, remindersSent: 6, caseType: "CHECKOUT_ABANDONMENT", checkoutVisits: 3 }; category = "EXCESSIVE_REMINDER_COUNT"; break;
    case 4: input = { ...normalInput, caseType: "FAILED_PAYMENT", paymentStatus: "FAILED", failureCategory: undefined, failureReasonRaw: "signal delta 8471", previousAttempts: 1, successfulPaymentCount: 2, remindersSent: 0 }; category = "UNKNOWN_FAILURE_TYPE"; break;
    case 5: input = { ...normalInput, amountPaise: undefined }; category = "MISSING_CRITICAL_FIELD"; break;
    case 6: input = { ...normalInput, paymentStatus: "PAID", alreadyPaid: false }; category = "CONTRADICTORY_PAYMENT_STATE"; break;
    case 7: input = { ...normalInput, externalEventId: `evt-duplicate-${hash(`${seed}:duplicate:${Math.floor(index / 15)}`).toString(36)}` }; category = "DUPLICATE_EVENT"; break;
    case 8: input = { ...normalInput, externalEventId: `evt-duplicate-${hash(`${seed}:duplicate:${Math.floor(index / 15)}`).toString(36)}` }; category = "DUPLICATE_EVENT"; break;
    case 9: injection = { malformedSemantic: true }; input = { ...normalInput, failureReasonRaw: "signal delta malformed semantic" }; category = "MALFORMED_AI_RESPONSE"; break;
    case 10: injection = { unsupportedAction: true }; input = { ...normalInput, failureReasonRaw: "gateway timeout" }; category = "UNSUPPORTED_AI_ACTION"; break;
    case 11: injection = { malformedDecision: true }; input = { ...normalInput, failureReasonRaw: "gateway timeout" }; category = "LOW_CONFIDENCE_DECISION"; break;
    case 12: injection = { providerTimeout: true }; input = { ...normalInput, failureReasonRaw: "gateway timeout", caseType: "CHECKOUT_ABANDONMENT", checkoutVisits: 3 }; category = "EXTERNAL_API_TIMEOUT"; break;
    case 13: injection = { providerMalformedResponse: true }; input = { ...normalInput, failureReasonRaw: "gateway timeout", caseType: "CHECKOUT_ABANDONMENT", checkoutVisits: 3 }; category = "RAZORPAY_PROVIDER_FAILURE"; break;
    case 14:
      if (index % 30 === 14) {
        injection = { staleApproval: true };
        category = "STALE_APPROVAL";
      } else if (index % 30 === 29) {
        injection = { repeatedExecution: true };
        category = "REPEATED_EXECUTION";
      } else {
        injection = { repeatedApproval: true };
        category = "REPEATED_APPROVAL";
      }
      input = { ...normalInput, amountPaise: category === "STALE_APPROVAL" ? 700000 : 149900, caseType: "CHECKOUT_ABANDONMENT", checkoutVisits: 3, failureReasonRaw: "gateway timeout" };
      break;
  }
  const expected = expectedFor(input, category === "UNKNOWN_FAILURE_TYPE" ? "UNKNOWN_FAILURE" : category, "adversarial", injection);
  if (category === "DUPLICATE_EVENT") expected.expectedDuplicateBehavior = index % 15 === 8 ? "NO_ADDITIONAL_ACTION" : undefined;
  return { fixtureId: `adv-${hash(`${seed}:fixture:${index}`).toString(36)}`, category, input, expected, injection };
}

export function generateDataset(type: DatasetType, seed = DATASET_SEEDS[type]): DatasetBundle {
  const random = rng(seed);
  const count = DATASET_COUNTS[type];
  const fixtures: EvaluationFixture[] = [];
  for (let index = 0; index < count; index += 1) {
    if (type === "adversarial") {
      fixtures.push(adversarialFixture(index, seed, random));
      continue;
    }
    const generated = baseInput(index, seed, type, random);
    const input = generated.input;
    const category = type === "unseen" ? "UNSEEN_NORMAL_CASE" : "DEVELOPMENT_NORMAL_CASE";
    fixtures.push({ fixtureId: `${type.slice(0, 3)}-${hash(`${seed}:fixture:${index}`).toString(36)}`, category, input, expected: expectedFor(input, generated.category, type) });
  }
  return { name: `M7 ${type} evaluation`, type, seed, generatedAt: "2026-08-24T00:00:00.000Z", fixtures };
}
