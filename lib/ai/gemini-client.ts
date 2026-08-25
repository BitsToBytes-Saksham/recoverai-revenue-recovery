import { GoogleGenAI } from "@google/genai";

import { getGeminiModel } from "@/lib/ai/provider";

let cachedClient: GoogleGenAI | null | undefined;

export function getGeminiClient(): GoogleGenAI | null {
  if (cachedClient !== undefined) return cachedClient;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  cachedClient = apiKey ? new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 30000,
      retryOptions: { attempts: 1 }
    }
  }) : null;
  return cachedClient;
}

export { getGeminiModel };
