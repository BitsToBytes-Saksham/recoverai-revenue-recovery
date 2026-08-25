export type AIProvider = "gemini" | "openai" | "none";

export function getAIProvider(): AIProvider {
  const configured = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (configured === "none") return "none";
  if (configured === "gemini" && process.env.GEMINI_API_KEY?.trim()) return "gemini";
  if (configured === "openai" && process.env.OPENAI_API_KEY?.trim()) return "openai";
  if (process.env.GEMINI_API_KEY?.trim()) return "gemini";
  if (process.env.OPENAI_API_KEY?.trim()) return "openai";
  return "none";
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.7-flash";
}
