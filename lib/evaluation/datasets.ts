import development from "@/datasets/development/fixtures.json";
import unseen from "@/datasets/unseen/fixtures.json";
import adversarial from "@/datasets/adversarial/fixtures.json";

import type { DatasetBundle, DatasetType } from "@/lib/evaluation/types";

const bundledDatasets: Record<DatasetType, DatasetBundle> = {
  development: development as DatasetBundle,
  unseen: unseen as DatasetBundle,
  adversarial: adversarial as DatasetBundle
};

export function getBundledEvaluationDataset(type: DatasetType): DatasetBundle {
  return bundledDatasets[type];
}
