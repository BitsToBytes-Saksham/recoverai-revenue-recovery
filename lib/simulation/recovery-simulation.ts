import { SUPPORTED_ACTIONS } from "@/lib/domain/enums";
import type { CounterfactualExplanation, RecoverySimulation, SimulationStrategy } from "@/lib/console/types";

export const SIMULATION_ACTIONS = [
  "CREATE_PAYMENT_LINK",
  "DEFER_RETRY",
  "SIMULATE_REMINDER",
  "HUMAN_REVIEW"
] as const;

export type SimulationInput = {
  caseFingerprint: string;
  amountPaise: number;
  caseType: string;
  failureCategory: string | null;
  contextState: string | null;
  previousAttempts: number | null;
  successfulPaymentCount: number | null;
  remindersSent: number | null;
  checkoutVisits: number | null;
  alreadyPaid: boolean;
  disputeActive: boolean;
  contradictionFlags: string[];
  safetyFlags: string[];
  selectedAction: string | null;
  policyOutcome: string | null;
  decisionReasonCodes: string[];
  decisionEvidenceFields: string[];
};

function clamp(value: number, minimum = 0, maximum = 100) {
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function categoryFit(action: string, category: string | null) {
  const fits: Record<string, string[]> = {
    CREATE_PAYMENT_LINK: ["CHECKOUT_ABANDONED", "TEMPORARY_NETWORK_FAILURE", "EXPIRED_LINK"],
    DEFER_RETRY: ["TEMPORARY_NETWORK_FAILURE", "INSUFFICIENT_FUNDS", "SUBSCRIPTION_FAILURE"],
    SIMULATE_REMINDER: ["OVERDUE_RECEIVABLE", "CHECKOUT_ABANDONED", "CUSTOMER_ABORTED"],
    HUMAN_REVIEW: ["UNKNOWN_FAILURE", "ISSUER_DECLINE", "DISPUTE", "ALREADY_PAID", "OVERDUE_RECEIVABLE"]
  };
  if (!category) return action === "HUMAN_REVIEW" ? 18 : -10;
  return fits[action]?.includes(category) ? 22 : 4;
}

function actionBase(action: string) {
  switch (action) {
    case "CREATE_PAYMENT_LINK": return 48;
    case "DEFER_RETRY": return 45;
    case "SIMULATE_REMINDER": return 40;
    case "HUMAN_REVIEW": return 34;
    default: return 0;
  }
}

function contactPressure(action: string): SimulationStrategy["contactPressure"] {
  if (action === "SIMULATE_REMINDER") return "Medium";
  if (action === "HUMAN_REVIEW") return "None";
  return "Low";
}

function delayFor(action: string) {
  if (action === "DEFER_RETRY") return "6 hours";
  if (action === "HUMAN_REVIEW") return "Manual";
  return "Immediate";
}

function scoreStrategy(input: SimulationInput, action: string, seed: string) {
  const contextAdjustment = input.contextState === "READY_FOR_ANALYSIS" ? 10 : input.contextState === "PARTIALLY_COMPLETE" ? 2 : -14;
  const historyAdjustment = Math.min(input.successfulPaymentCount ?? 0, 5) * 2;
  const attemptAdjustment = -Math.min(input.previousAttempts ?? 0, 4) * (action === "DEFER_RETRY" ? 1 : 2);
  const reminderAdjustment = -Math.min(input.remindersSent ?? 0, 4) * (action === "SIMULATE_REMINDER" ? 5 : 2);
  const checkoutAdjustment = action === "CREATE_PAYMENT_LINK" ? Math.min(input.checkoutVisits ?? 0, 3) * 3 : 0;
  const amountAdjustment = input.amountPaise > 500000 && action === "CREATE_PAYMENT_LINK" ? -12 : 0;
  const safetyAdjustment = input.alreadyPaid || input.disputeActive || input.contradictionFlags.length > 0 || input.safetyFlags.length > 0
    ? action === "HUMAN_REVIEW" ? 34 : -24
    : 0;
  const policyAdjustment = ["BLOCK", "SUPPRESS", "EXCEPTION"].includes(input.policyOutcome ?? "") && action !== "HUMAN_REVIEW" ? -24 : 0;
  const seedNudge = (hash(`${seed}:${input.caseFingerprint}:${action}`) % 7) - 3;

  return clamp(
    actionBase(action) + categoryFit(action, input.failureCategory) + contextAdjustment + historyAdjustment + attemptAdjustment + reminderAdjustment + checkoutAdjustment + amountAdjustment + safetyAdjustment + policyAdjustment + seedNudge
  );
}

function rationaleFor(input: SimulationInput, action: string, score: number) {
  const reasons = [
    `${input.failureCategory ?? "Unclassified failure"} fit`,
    `${input.contextState ?? "Unknown"} context`,
    `${input.successfulPaymentCount ?? 0} prior successful payments`,
    `${input.previousAttempts ?? 0} previous attempts`
  ];
  if (input.remindersSent) reasons.push(`${input.remindersSent} reminders already sent`);
  if (input.disputeActive || input.alreadyPaid || input.contradictionFlags.length > 0 || input.safetyFlags.length > 0) reasons.push("safety signal present");
  return `Simulation Score ${score}: ${action.replaceAll("_", " ").toLowerCase()} compared using ${reasons.join(", ")}.`;
}

export function runRecoverySimulation(input: SimulationInput, seed = "m6-default"): RecoverySimulation {
  const strategies = SIMULATION_ACTIONS
    .map((action) => {
      const score = scoreStrategy(input, action, seed);
      return {
        action,
        score,
        contactPressure: contactPressure(action),
        delay: delayFor(action),
        rationale: rationaleFor(input, action, score)
      } satisfies SimulationStrategy;
    })
    .sort((left, right) => right.score - left.score || left.action.localeCompare(right.action));

  const selectedAction = input.selectedAction && (SIMULATION_ACTIONS as readonly string[]).includes(input.selectedAction)
    ? input.selectedAction
    : strategies[0]?.action ?? "HUMAN_REVIEW";
  const selected = strategies.find((strategy) => strategy.action === selectedAction) ?? strategies[0];
  const hardStop = input.alreadyPaid || input.disputeActive || input.contradictionFlags.length > 0 || input.safetyFlags.length > 0 || input.contextState !== "READY_FOR_ANALYSIS" || ["BLOCK", "SUPPRESS", "EXCEPTION"].includes(input.policyOutcome ?? "");
  const outcome = !selected || hardStop || selected.action === "HUMAN_REVIEW"
    ? "SIMULATED_UNRESOLVED"
    : hash(`${seed}:${input.caseFingerprint}:outcome`) % 100 < selected.score
      ? "SIMULATED_RECOVERED"
      : "SIMULATED_UNRESOLVED";

  const notes = [
    "Heuristic comparison only; this is not a calibrated recovery probability.",
    "The same seed and case context reproduce the same result.",
    `Policy compatibility was ${input.policyOutcome ?? "not evaluated"}.`
  ];

  return {
    seed,
    selectedAction: selected?.action ?? "HUMAN_REVIEW",
    outcome,
    recoveredAmountPaise: outcome === "SIMULATED_RECOVERED" ? input.amountPaise : 0,
    strategies,
    notes
  };
}

export function buildCounterfactualExplanation(input: SimulationInput, simulation: RecoverySimulation): CounterfactualExplanation {
  const selected = simulation.strategies.find((strategy) => strategy.action === simulation.selectedAction) ?? simulation.strategies[0];
  const selectedLabel = simulation.selectedAction.replaceAll("_", " ");
  const whySelected = input.selectedAction
    ? `The persisted recommendation is ${selectedLabel}. Structured reason codes (${input.decisionReasonCodes.join(", ") || "none"}) and evidence fields (${input.decisionEvidenceFields.join(", ") || "none"}) are shown alongside its Simulation Score of ${selected?.score ?? 0}.`
    : `No persisted recommendation exists yet. The simulation ranks ${selectedLabel} highest from the available case context.`;

  const alternatives = simulation.strategies
    .filter((strategy) => strategy.action !== simulation.selectedAction)
    .slice(0, 3)
    .map((strategy) => ({
      action: strategy.action,
      explanation: `${strategy.action.replaceAll("_", " ")} scored ${strategy.score} versus ${selected?.score ?? 0} for the selected strategy; ${strategy.delay.toLowerCase()} timing and ${strategy.contactPressure.toLowerCase()} contact pressure were included.`
    }));

  if (input.policyOutcome && ["BLOCK", "SUPPRESS", "EXCEPTION"].includes(input.policyOutcome)) {
    alternatives.unshift({
      action: "POLICY_BOUNDARY",
      explanation: `Deterministic policy outcome ${input.policyOutcome} prevents an autonomous recovery action regardless of the heuristic ranking.`
    });
  }

  return { selected: selectedLabel, whySelected, alternatives };
}

export function isSupportedSimulationAction(action: string): action is (typeof SIMULATION_ACTIONS)[number] {
  return (SIMULATION_ACTIONS as readonly string[]).includes(action) && (SUPPORTED_ACTIONS as readonly string[]).includes(action);
}
