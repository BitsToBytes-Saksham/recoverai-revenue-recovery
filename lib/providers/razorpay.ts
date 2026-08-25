import { z } from "zod";

const BASE_URL = "https://api.razorpay.com/v1";

const paymentLinkSchema = z.object({
  id: z.string().min(1),
  short_url: z.string().min(1),
  status: z.string().min(1),
  reference_id: z.string().min(1),
  amount: z.number().int().nonnegative(),
  currency: z.string().min(3),
  created_at: z.number().int().optional(),
  updated_at: z.number().int().optional(),
  amount_paid: z.number().int().nonnegative().optional()
}).passthrough();

export type RazorpayPaymentLink = z.infer<typeof paymentLinkSchema>;

export type RazorpayFailureCode =
  | "CONFIGURATION_ERROR"
  | "INVALID_CREDENTIALS"
  | "RATE_LIMITED"
  | "PROVIDER_4XX"
  | "PROVIDER_5XX"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "MALFORMED_RESPONSE"
  | "REFERENCE_REQUIRES_RECONCILIATION";

export class RazorpayProviderError extends Error {
  constructor(
    message: string,
    readonly code: RazorpayFailureCode,
    readonly statusCode?: number,
    readonly ambiguous = false
  ) {
    super(message);
    this.name = "RazorpayProviderError";
  }
}

type RazorpayConfig = {
  keyId: string;
  keySecret: string;
};

type RequestInitWithSignal = RequestInit & { signal: AbortSignal };
type FetchLike = (input: RequestInfo | URL, init?: RequestInitWithSignal) => Promise<Response>;

function getConfig(): RazorpayConfig {
  const mode = process.env.RAZORPAY_MODE?.trim().toLowerCase();
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  if (mode !== "test") {
    throw new RazorpayProviderError("RAZORPAY_MODE must be exactly test", "CONFIGURATION_ERROR");
  }
  if (!keyId || !keySecret) {
    throw new RazorpayProviderError("Razorpay test credentials are missing", "CONFIGURATION_ERROR");
  }
  if (!keyId.startsWith("rzp_test_")) {
    throw new RazorpayProviderError("Only rzp_test_ credentials are accepted", "CONFIGURATION_ERROR");
  }

  return { keyId, keySecret };
}

function parseErrorMessage(body: unknown): string {
  if (!body || typeof body !== "object") return "Razorpay returned an error";
  const error = (body as { error?: { description?: unknown } }).error;
  return typeof error?.description === "string" ? error.description : "Razorpay returned an error";
}

export function createRazorpayClient(fetchImpl: FetchLike = fetch) {
  const config = getConfig();
  const authorization = `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`;

  async function request(path: string, init: RequestInit = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetchImpl(`${BASE_URL}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
          ...(init.headers ?? {})
        }
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message = parseErrorMessage(body);
        if (response.status === 401) throw new RazorpayProviderError(message, "INVALID_CREDENTIALS", response.status);
        if (response.status === 429) throw new RazorpayProviderError(message, "RATE_LIMITED", response.status, true);
        if (response.status >= 500) throw new RazorpayProviderError(message, "PROVIDER_5XX", response.status, true);
        if (response.status === 400 && /reference/i.test(message)) throw new RazorpayProviderError(message, "REFERENCE_REQUIRES_RECONCILIATION", response.status, true);
        throw new RazorpayProviderError(message, "PROVIDER_4XX", response.status);
      }
      return body;
    } catch (error) {
      if (error instanceof RazorpayProviderError) throw error;
      if (error instanceof Error && error.name === "AbortError") throw new RazorpayProviderError("Razorpay request timed out", "TIMEOUT", undefined, true);
      throw new RazorpayProviderError("Razorpay network request failed", "NETWORK_ERROR", undefined, true);
    } finally {
      clearTimeout(timeout);
    }
  }

  async function createStandardPaymentLink(input: { amountPaise: number; referenceId: string; caseId: string; actionId: string }) {
    const body = await request("/payment_links", {
      method: "POST",
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: "INR",
        reference_id: input.referenceId,
        description: `Revenue recovery for case ${input.caseId}`,
        reminder_enable: false,
        notes: {
          recovery_case_id: input.caseId,
          recovery_action_id: input.actionId
        }
      })
    });
    const parsed = paymentLinkSchema.safeParse(body);
    if (!parsed.success) throw new RazorpayProviderError("Razorpay create response failed schema validation", "MALFORMED_RESPONSE");
    return parsed.data;
  }

  async function fetchStandardPaymentLinkById(providerId: string) {
    const body = await request(`/payment_links/${encodeURIComponent(providerId)}`, { method: "GET" });
    const parsed = paymentLinkSchema.safeParse(body);
    if (!parsed.success) throw new RazorpayProviderError("Razorpay fetch-by-ID response failed schema validation", "MALFORMED_RESPONSE");
    return parsed.data;
  }

  async function fetchStandardPaymentLinksByReference(referenceId: string) {
    const body = await request(`/payment_links?reference_id=${encodeURIComponent(referenceId)}`, { method: "GET" });
    if (!body || typeof body !== "object") throw new RazorpayProviderError("Razorpay reference reconciliation response was not an object", "MALFORMED_RESPONSE");
    const collection = body as { payment_links?: unknown; items?: unknown };
    const collectionField = Array.isArray(collection.payment_links) ? "payment_links" : Array.isArray(collection.items) ? "items" : null;
    if (!collectionField) throw new RazorpayProviderError("Razorpay reference reconciliation response contained no link collection", "MALFORMED_RESPONSE");
    const links = (collection[collectionField] as unknown[]).map((item) => paymentLinkSchema.safeParse(item));
    if (links.some((item) => !item.success)) throw new RazorpayProviderError("Razorpay reference reconciliation contained an invalid link", "MALFORMED_RESPONSE");
    return { links: links.filter((item): item is z.SafeParseSuccess<RazorpayPaymentLink> => item.success).map((item) => item.data), collectionField };
  }

  return { createStandardPaymentLink, fetchStandardPaymentLinkById, fetchStandardPaymentLinksByReference };
}
