import OpenAI from "openai";

let cachedClient: OpenAI | null | undefined;

export function getOpenAIClient(): OpenAI | null {
  if (cachedClient !== undefined) return cachedClient;

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  cachedClient = apiKey ? new OpenAI({ apiKey }) : null;
  return cachedClient;
}

export function getOpenAIModel(): string {
  return process.env.OPENAI_MODEL?.trim() || "gpt-5.6";
}
