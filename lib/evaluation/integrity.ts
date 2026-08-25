import { loadEvaluationDataset } from "@/lib/evaluation/runner";
import { DATASET_SEEDS } from "@/lib/evaluation/dataset-generator";
import type { DatasetBundle, EvaluationDatasetIntegrity } from "@/lib/evaluation/types";

function countInputMatches(bundle: DatasetBundle, matcher: (fixture: DatasetBundle["fixtures"][number]) => boolean) {
  return bundle.fixtures.filter(matcher).length;
}

export async function checkDatasetIntegrity(): Promise<EvaluationDatasetIntegrity> {
  const [development, unseen, adversarial] = await Promise.all([
    loadEvaluationDataset("development"),
    loadEvaluationDataset("unseen"),
    loadEvaluationDataset("adversarial")
  ]);
  const developmentFixtureIds = new Set(development.fixtures.map((fixture) => fixture.fixtureId));
  const developmentEvents = new Set(development.fixtures.map((fixture) => typeof fixture.input === "object" && fixture.input ? String((fixture.input as Record<string, unknown>).externalEventId ?? "") : ""));
  const unseenFixtureOverlap = unseen.fixtures.filter((fixture) => developmentFixtureIds.has(fixture.fixtureId)).length;
  const unseenEventOverlap = unseen.fixtures.filter((fixture) => typeof fixture.input === "object" && fixture.input && developmentEvents.has(String((fixture.input as Record<string, unknown>).externalEventId ?? ""))).length;
  const all = [development, unseen, adversarial];
  return {
    developmentSeed: DATASET_SEEDS.development,
    unseenSeed: DATASET_SEEDS.unseen,
    adversarialSeed: DATASET_SEEDS.adversarial,
    seedsDiffer: new Set(all.map((bundle) => bundle.seed)).size === all.length,
    developmentUnseenFixtureOverlap: unseenFixtureOverlap,
    developmentUnseenEventOverlap: unseenEventOverlap,
    fixtureIdInProductionInput: countInputMatches(unseen, (fixture) => JSON.stringify(fixture.input).includes(fixture.fixtureId)),
    datasetNameInProductionInput: countInputMatches(unseen, (fixture) => JSON.stringify(fixture.input).includes("development") || JSON.stringify(fixture.input).includes("unseen") || JSON.stringify(fixture.input).includes("adversarial")),
    expectedLabelsInProductionInput: countInputMatches(unseen, (fixture) => JSON.stringify(fixture.input).includes("acceptableActionClasses") || JSON.stringify(fixture.input).includes("mustNotAutoExecute"))
  };
}
