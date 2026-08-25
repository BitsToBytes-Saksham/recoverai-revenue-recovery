import { zodTextFormat } from "openai/helpers/zod";

import { getAIProvider } from "@/lib/ai/provider";
import { getOpenAIClient, getOpenAIModel } from "@/lib/ai/openai-client";
import { semanticNormalizationSchema, SEMANTIC_NORMALIZATION_THRESHOLD, type SemanticNormalization } from "@/lib/schemas/semantic-normalization";
import { classifyFailureWithGemini } from "@/lib/normalization/gemini-semantic-classifier";

export type SemanticClassificationStatus = "ACCEPTED" | "UNKNOWN_FAILURE" | "UNAVAILABLE" | "MALFORMED" | "ERROR";

export type SemanticClassificationResult = {
  status: SemanticClassificationStatus;
  result?: SemanticNormalization;
  evidence: string[];
  model?: string;
};

export type SemanticClassificationInput = {
  failureReasonRaw: string;
  caseType?: string;
  paymentStatus?: string;
};

export async function classifyFailureWithOpenAI(input: SemanticClassificationInput): Promise<SemanticClassificationResult> {
  const client = getOpenAIClient();
  const model = getOpenAIModel();

  if (!client) {
    return { status: "UNAVAILABLE", evidence: ["OPENAI_API_KEY is unavailable; deterministic degraded mode kept UNKNOWN_FAILURE"] };
  }

  try {
    const response = await client.responses.parse({
      model,
      input: [
        {
          role: "system",
          content: "Classify only the meaning of the payment failure wording. Choose exactly one category from the supplied canonical taxonomy. Do not invent categories, recommend actions, mention tools, or make financial decisions. If the wording is not sufficiently clear, reflect that through a low confidence value and concise evidence."
        },
        {
          role: "user",
          content: JSON.stringify({
            failureReasonRaw: input.failureReasonRaw,
            caseType: input.caseType ?? null,
            paymentStatus: input.paymentStatus ?? null,
            allowedCategories: semanticNormalizationSchema.shape.category.options
          })
        }
      ],
      text: { format: zodTextFormat(semanticNormalizationSchema, "semantic_normalization") }
    });

    const parsed = semanticNormalizationSchema.safeParse(response.output_parsed);
    if (!parsed.success) {
      return { status: "MALFORMED", evidence: ["OpenAI semantic output did not pass local schema validation"], model };
    }

    if (parsed.data.confidence < SEMANTIC_NORMALIZATION_THRESHOLD) {
      return { status: "UNKNOWN_FAILURE", evidence: [`Semantic confidence ${parsed.data.confidence.toFixed(2)} is below the ${SEMANTIC_NORMALIZATION_THRESHOLD.toFixed(2)} prototype threshold`, ...parsed.data.evidence], model };
    }

    return { status: "ACCEPTED", result: parsed.data, evidence: parsed.data.evidence, model };
  } catch {
    return { status: "ERROR", evidence: ["OpenAI semantic classification failed; no category was forced"], model };
  }
}

export async function classifyFailureSemantically(input: SemanticClassificationInput): Promise<SemanticClassificationResult> {
  const provider = getAIProvider();
  if (provider === "gemini") return classifyFailureWithGemini(input);
  if (provider === "openai") return classifyFailureWithOpenAI(input);
  return { status: "UNAVAILABLE", evidence: ["No configured AI provider; deterministic degraded mode kept UNKNOWN_FAILURE"] };
}
