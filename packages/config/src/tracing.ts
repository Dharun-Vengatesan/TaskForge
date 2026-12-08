import { randomBytes } from "node:crypto";

export interface TraceContext {
  traceId: string;
  spanId: string;
  traceparent: string;
}

/**
 * Parse an incoming W3C `traceparent` header or generate a new 128-bit trace context
 * so jobs can be correlated across HTTP API -> MongoDB/Queue -> Worker execution.
 */
export function resolveTraceContext(incomingTraceparent?: string | string[]): TraceContext {
  const raw = Array.isArray(incomingTraceparent)
    ? incomingTraceparent[0]
    : incomingTraceparent;

  if (typeof raw === "string") {
    const match = /^00-([a-f0-9]{32})-([a-f0-9]{16})-[a-f0-9]{2}$/i.exec(raw.trim());
    if (match && match[1]) {
      const spanId = randomBytes(8).toString("hex");
      return {
        traceId: match[1].toLowerCase(),
        spanId,
        traceparent: `00-${match[1].toLowerCase()}-${spanId}-01`,
      };
    }
  }

  const traceId = randomBytes(16).toString("hex");
  const spanId = randomBytes(8).toString("hex");
  return {
    traceId,
    spanId,
    traceparent: `00-${traceId}-${spanId}-01`,
  };
}
