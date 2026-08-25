import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { decideAndPersistRecoveryCase } from "@/lib/agent/persist-decision";

describe("M3 persisted AgentDecision", () => {
  afterAll(async () => {
    await db.agentDecision.deleteMany({ where: { recoveryCase: { externalEventId: "m1-failed-upi-001" } } });
    await db["$disconnect"]();
  });

  it("persists a validated degraded recommendation without executing anything", async () => {
    process.env.OPENAI_API_KEY = "";
    process.env.AI_PROVIDER = "none";
    const recoveryCase = await db.recoveryCase.findUnique({ where: { merchantId_externalEventId: { merchantId: "demo-merchant", externalEventId: "m1-failed-upi-001" } } });
    expect(recoveryCase).not.toBeNull();
    if (!recoveryCase) return;

    const result = await decideAndPersistRecoveryCase(recoveryCase.id);
    expect(result.result.mode).toBe("DEGRADED");
    expect(result.result.provider).toBe("none");
    expect(result.decision.recommendedAction).toBe("CREATE_PAYMENT_LINK");
    expect(result.decision.status).toBe("FALLBACK");
    expect(result.decision.recoveryCaseId).toBe(recoveryCase.id);
    await expect(db.auditEvent.findFirst({ where: { recoveryCaseId: recoveryCase.id, eventType: "AGENT_DECISION_CREATED" } })).resolves.not.toBeNull();
  });
});
