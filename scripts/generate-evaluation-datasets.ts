import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { DATASET_SEEDS, generateDataset } from "@/lib/evaluation/dataset-generator";
import type { DatasetType } from "@/lib/evaluation/types";

const root = join(process.cwd(), "datasets");

async function main() {
  for (const type of ["development", "unseen", "adversarial"] as DatasetType[]) {
    const bundle = generateDataset(type, DATASET_SEEDS[type]);
    const folder = join(root, type);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "fixtures.json"), `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
    console.log(`${type}: ${bundle.fixtures.length} fixtures / seed ${bundle.seed}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
