import { GoogleGenAI } from "@google/genai";

import { getGeminiModel } from "@/lib/ai/provider";

let cachedClient: GoogleGenAI | null | undefined;
export const GEMINI_REQUEST_TIMEOUT_MS = 8_000;

export async function withGeminiTimeout<T>(request: Promise<T>, timeoutMs = GEMINI_REQUEST_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("GEMINI_REQUEST_TIMEOUT")), timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function getGeminiClient(): GoogleGenAI | null {
  if (cachedClient !== undefined) return cachedClient;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  cachedClient = apiKey ? new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: GEMINI_REQUEST_TIMEOUT_MS,
      retryOptions: { attempts: 1 }
    }
  }) : null;
  return cachedClient;
}

export { getGeminiModel };
