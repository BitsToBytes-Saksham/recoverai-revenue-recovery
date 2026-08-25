import type { LifecycleState } from "@/lib/domain/enums";

export const allowedLifecycleTransitions: Record<LifecycleState, readonly LifecycleState[]> = {
  RECEIVED: ["VALIDATING"],
  VALIDATING: ["NORMALIZING", "EXCEPTION"],
  NORMALIZING: ["READY_FOR_ANALYSIS", "HUMAN_REVIEW", "EXCEPTION", "DUPLICATE_IGNORED"],
  READY_FOR_ANALYSIS: [],
  HUMAN_REVIEW: [],
  EXCEPTION: [],
  DUPLICATE_IGNORED: []
};

export function assertAllowedTransition(from: string, to: string): asserts to is LifecycleState {
  const transitions = allowedLifecycleTransitions[from as LifecycleState];
  if (!transitions || !transitions.includes(to as LifecycleState)) {
    throw new Error(`INVALID_STATE_TRANSITION:${from}->${to}`);
  }
}
