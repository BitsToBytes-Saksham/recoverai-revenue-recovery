import { db } from "@/lib/db";
import { toRecoveryCaseView } from "@/lib/recovery-case/view";

export async function listRecoveryCases(merchantId = "demo-merchant") {
  const cases = await db.recoveryCase.findMany({
    where: { merchantId },
    orderBy: { createdAt: "desc" },
    take: 100
  });

  return cases.map(toRecoveryCaseView);
}
