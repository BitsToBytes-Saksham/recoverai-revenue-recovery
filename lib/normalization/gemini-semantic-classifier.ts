import { getGeminiClient, getGeminiModel, withGeminiTimeout } from "@/lib/ai/gemini-client";
import { semanticNormalizationJsonSchema, semanticNormalizationSchema, SEMANTIC_NORMALIZATION_THRESHOLD } from "@/lib/schemas/semantic-normalization";
import type { SemanticClassificationInput, SemanticClassificationResult } from "@/lib/normalization/semantic-classifier";

export async function classifyFailureWithGemini(input: SemanticClassificationInput): Promise<SemanticClassificationResult> {
  const client = getGeminiClient();
  const model = getGeminiModel();

  if (!client) {
    return { status: "UNAVAILABLE", evidence: ["GEMINI_API_KEY is unavailable; deterministic degraded mode kept UNKNOWN_FAILURE"], model };
  }

  try {
    const interaction = await withGeminiTimeout(client.interactions.create({
      model,
      input: [
        "Classify only the meaning of this payment failure wording.",
        "Choose exactly one category from the allowed taxonomy.",
        "Do not invent categories, recommend actions, call tools, or make financial decisions.",
        `Allowed taxonomy: ${JSON.stringify(semanticNormalizationJsonSchema.properties.category.enum)}`,
        `Input: ${JSON.stringify({ failureReasonRaw: input.failureReasonRaw, caseType: input.caseType ?? null, paymentStatus: input.paymentStatus ?? null })}`
      ].join("\n"),
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: semanticNormalizationJsonSchema
      }
    }));

    if (!interaction.output_text) {
      return { status: "MALFORMED", evidence: ["Gemini returned no structured output"], model };
    }
    const parsedJson: unknown = JSON.parse(interaction.output_text);
    const parsed = semanticNormalizationSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return { status: "MALFORMED", evidence: ["Gemini semantic output failed local schema validation"], model };
    }

    if (parsed.data.confidence < SEMANTIC_NORMALIZATION_THRESHOLD) {
      return { status: "UNKNOWN_FAILURE", evidence: [`Gemini semantic confidence ${parsed.data.confidence.toFixed(2)} is below the ${SEMANTIC_NORMALIZATION_THRESHOLD.toFixed(2)} prototype threshold`, ...parsed.data.evidence], model };
    }

    return { status: "ACCEPTED", result: parsed.data, evidence: parsed.data.evidence, model };
  } catch {
    return { status: "ERROR", evidence: ["Gemini semantic classification failed; no category was forced"], model };
  }
}
