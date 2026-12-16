export type JobStatus =
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "RETRYING"
  | "CANCELLED";

export interface MobileHealth {
  status: string;
  service: string;
  version: string;
  uptimeSeconds: number;
}

export interface MobileMetrics {
  totalJobs: number;
  queuedJobs: number;
  activeJobs: number;
  retryingJobs: number;
  completedJobs: number;
  failedJobs: number;
  cancelledJobs: number;
  activeWorkers: number;
  successRate: number | null;
  avgDurationMs: number | null;
}

export interface MobileJob {
  id: string;
  name: string;
  type: string;
  queue: string;
  status: JobStatus;
  attemptCount: number;
  maxAttempts: number;
  durationMs: number | null;
  error: { message: string } | null;
  createdAt: string;
}

export interface MobileWorker {
  id: string;
  workerId: string;
  status: "ONLINE" | "DRAINING" | "OFFLINE";
  processedCount: number;
  failedCount: number;
  lastHeartbeatAt: string;
}

export interface MobileWorkflow {
  id: string;
  name: string;
  description: string;
  topologicalOrder: string[];
}

export function normalizeApiUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function getDefaultApiBaseUrl(platformOs: string): string {
  const configured =
    typeof process !== "undefined" ? process.env["EXPO_PUBLIC_API_URL"] : undefined;
  if (configured && configured.trim().length > 0) {
    return normalizeApiUrl(configured);
  }
  if (platformOs === "android") {
    return "http://10.0.2.2:3001";
  }
  return "http://localhost:3001";
}

export async function mobileRequest<T>(
  baseUrl: string,
  path: string,
  token: string | null,
  init?: RequestInit,
): Promise<T> {
  const url = `${normalizeApiUrl(baseUrl)}${path}`;
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  }

  return (await response.json()) as T;
}

export const mobileApi = {
  health: (baseUrl: string) => mobileRequest<MobileHealth>(baseUrl, "/health", null),
  metrics: (baseUrl: string, token: string | null) =>
    mobileRequest<MobileMetrics>(baseUrl, "/api/v1/metrics/summary", token),
  jobs: (baseUrl: string, token: string | null, status?: string) => {
    const query = status && status !== "ALL" ? `?status=${encodeURIComponent(status)}&limit=25` : "?limit=25";
    return mobileRequest<{ items: MobileJob[] }>(baseUrl, `/api/v1/jobs${query}`, token);
  },
  createJob: (
    baseUrl: string,
    token: string | null,
    input: { name: string; type: string; payload: Record<string, unknown> },
  ) =>
    mobileRequest<{ job: MobileJob }>(baseUrl, "/api/v1/jobs", token, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  retryJob: (baseUrl: string, token: string | null, id: string) =>
    mobileRequest<{ job: MobileJob }>(baseUrl, `/api/v1/jobs/${id}/retry`, token, {
      method: "POST",
    }),
  cancelJob: (baseUrl: string, token: string | null, id: string) =>
    mobileRequest<{ job: MobileJob }>(baseUrl, `/api/v1/jobs/${id}/cancel`, token, {
      method: "POST",
    }),
  workers: (baseUrl: string, token: string | null) =>
    mobileRequest<{ items: MobileWorker[] }>(baseUrl, "/api/v1/workers", token),
  workflows: (baseUrl: string, token: string | null) =>
    mobileRequest<{ items: MobileWorkflow[] }>(baseUrl, "/api/v1/workflows", token),
  executeWorkflow: (baseUrl: string, token: string | null, id: string) =>
    mobileRequest<{ execution: { id: string; status: string } }>(
      baseUrl,
      `/api/v1/workflows/${id}/execute`,
      token,
      { method: "POST", body: JSON.stringify({ input: { triggeredFrom: "mobile" } }) },
    ),
  login: (baseUrl: string, email: string, password: string) =>
    mobileRequest<{ token: string; user: { email: string; name: string; role: string } }>(
      baseUrl,
      "/api/v1/auth/login",
      null,
      { method: "POST", body: JSON.stringify({ email, password }) },
    ),
};
