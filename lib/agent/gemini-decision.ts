import { getGeminiClient, getGeminiModel, withGeminiTimeout } from "@/lib/ai/gemini-client";
import { agentDecisionJsonSchema, agentDecisionSchema } from "@/lib/schemas/agent-decision";
import type { DecisionContext } from "@/lib/agent/decision-engine";
import type { OpenAIDecisionResult } from "@/lib/agent/openai-decision";

export async function requestGeminiDecision(context: DecisionContext): Promise<OpenAIDecisionResult> {
  const client = getGeminiClient();
  const model = getGeminiModel();

  if (!client) return { status: "UNAVAILABLE", issues: ["GEMINI_API_KEY is unavailable"], model, provider: "gemini" };

  try {
    const interaction = await withGeminiTimeout(client.interactions.create({
      model,
      input: [
        "You are a bounded revenue-recovery decision analyst.",
        "Recommend one supported next step only. Do not execute actions, call tools, invent policies, or override safety flags.",
        "Your output is a recommendation for a later deterministic policy engine, not authorization.",
        `Canonical case context: ${JSON.stringify(context)}`,
        `Allowed action taxonomy: ${JSON.stringify(agentDecisionJsonSchema.properties.recommendedAction.enum)}`,
        `Allowed contact strategies: ${JSON.stringify(agentDecisionJsonSchema.properties.contactStrategy.enum)}`
      ].join("\n"),
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: agentDecisionJsonSchema
      }
    }));

    if (!interaction.output_text) return { status: "INVALID", issues: ["Gemini returned no structured decision output"], model, provider: "gemini" };
    const parsedJson: unknown = JSON.parse(interaction.output_text);
    const parsed = agentDecisionSchema.safeParse(parsedJson);
    if (!parsed.success) return { status: "INVALID", issues: ["Gemini decision output failed local schema validation"], model, provider: "gemini" };
    return { status: "VALID", decision: parsed.data, model, provider: "gemini" };
  } catch {
    return { status: "ERROR", issues: ["Gemini decision request failed"], model, provider: "gemini" };
  }
}
