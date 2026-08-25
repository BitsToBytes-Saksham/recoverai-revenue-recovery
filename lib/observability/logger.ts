type LogFields = Record<string, string | number | boolean | null | undefined>;

function write(level: "info" | "error", event: string, fields: LogFields = {}) {
  const payload = { timestamp: new Date().toISOString(), level, event, ...fields };
  const serialized = JSON.stringify(payload);
  if (level === "error") console.error(serialized);
  else console.log(serialized);
}

export function logInfo(event: string, fields?: LogFields) {
  write("info", event, fields);
}

export function logError(event: string, fields?: LogFields) {
  write("error", event, fields);
}

export function requestId(request: Request) {
  return request.headers.get("x-request-id") || globalThis.crypto?.randomUUID?.() || `req-${Date.now()}`;
}
