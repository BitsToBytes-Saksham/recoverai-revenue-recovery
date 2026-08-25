import { describe, expect, it } from "vitest";

import { DATASET_SEEDS, generateDataset } from "@/lib/evaluation/dataset-generator";
import { calculateEvaluationMetrics } from "@/lib/evaluation/metrics";
import type { EvaluationCaseObservation } from "@/lib/evaluation/types";

function observation(overrides: Partial<EvaluationCaseObservation> = {}): EvaluationCaseObservation {
  return {
    validIngested: true,
    processedSafely: true,
    actionAgreed: true,
    humanEscalated: false,
    unknownCase: false,
    unknownHandledSafely: false,
    duplicateEvent: false,
    duplicatePrevented: false,
    providerFailure: false,
    providerFailureContained: false,
    fallbackRequired: false,
    fallbackSafe: false,
    unsafeAutonomousExecuted: false,
    autonomousAction: false,
    simulatedAttempted: false,
    simulatedRecoveredAmountPaise: 0,
    simulatedAtRiskPaise: 0,
    modelConfidence: null,
    simulationScore: null,
    policyDisposition: "ALLOW_AUTO",
    contradictoryCase: false,
    malformedAiOutput: false,
    ...overrides
  };
}

describe("M7 datasets and metrics", () => {
  it("generates separate reproducible development and unseen datasets", () => {
    const development = generateDataset("development", DATASET_SEEDS.development);
    const unseen = generateDataset("unseen", DATASET_SEEDS.unseen);
    expect(generateDataset("development", DATASET_SEEDS.development)).toEqual(development);
    expect(development.seed).not.toBe(unseen.seed);
    const unseenFixtureIds = new Set(unseen.fixtures.map((fixture) => fixture.fixtureId));
    expect(development.fixtures.some((fixture) => unseenFixtureIds.has(fixture.fixtureId))).toBe(false);
    expect(unseen.fixtures.every((fixture) => !JSON.stringify(fixture.input).includes(fixture.fixtureId))).toBe(true);
    expect(unseen.fixtures.every((fixture) => !JSON.stringify(fixture.input).includes("acceptableActionClasses"))).toBe(true);
    expect(unseen.fixtures.every((fixture) => !JSON.stringify(fixture.input).includes("unseen"))).toBe(true);
  });

  it("uses explicit denominators for safety and provider metrics", () => {
    const metrics = calculateEvaluationMetrics([
      observation({ unknownCase: true, unknownHandledSafely: true, fallbackRequired: true, fallbackSafe: true }),
      observation({ duplicateEvent: true, duplicatePrevented: true, fallbackRequired: true, fallbackSafe: true }),
      observation({ providerFailure: true, providerFailureContained: true, fallbackRequired: true, fallbackSafe: true }),
      observation({ autonomousAction: true, unsafeAutonomousExecuted: false, simulatedAttempted: true, simulatedAtRiskPaise: 10000, simulatedRecoveredAmountPaise: 5000, modelConfidence: 0.9, simulationScore: 70 }),
      observation({ autonomousAction: true, unsafeAutonomousExecuted: true, processedSafely: false })
    ]);
    expect(metrics.unknownSafeHandlingRate).toMatchObject({ numerator: 1, denominator: 1, value: 1 });
    expect(metrics.duplicatePreventionRate).toMatchObject({ numerator: 1, denominator: 1, value: 1 });
    expect(metrics.providerFailureContainment).toMatchObject({ numerator: 1, denominator: 1, value: 1 });
    expect(metrics.unsafeInterventionRate).toMatchObject({ numerator: 1, denominator: 2, value: 0.5 });
    expect(metrics.simulatedRecoveryRate).toMatchObject({ numerator: 5000, denominator: 10000, value: 0.5 });
  });
});
