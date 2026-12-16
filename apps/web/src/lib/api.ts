export interface ApiHealth {
  status: "ok" | "degraded" | "error";
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface ApiInfo {
  name: string;
  version: string;
  stack?: string;
  queueDriver?: string;
  tagline: string;
  capabilities: {
    jobTypes: string[];
    jobStatuses: string[];
    queues: string[];
  };
}

export interface DashboardMetrics {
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

export interface JobAttemptItem {
  id: string;
  attemptNumber: number;
  workerId: string;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  output: Record<string, unknown> | null;
  error: { message: string; code?: string } | null;
}

export interface JobItem {
  id: string;
  name: string;
  type: string;
  queue: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "RETRYING" | "CANCELLED";
  priority: number;
  attemptCount: number;
  maxAttempts: number;
  timeoutMs: number;
  idempotencyKey: string | null;
  correlationId: string;
  scheduledFor: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  error: { message: string; code?: string } | null;
  createdAt: string;
  updatedAt: string;
  attempts?: JobAttemptItem[];
}

export interface JobEventItem {
  id: string;
  jobId?: string | null;
  eventType: string;
  status: string | null;
  workerId: string | null;
  message: string;
  createdAt: string;
}

export interface AnalyticsResponse {
  hours: number;
  timeline: Array<{
    time: string;
    completed: number;
    failed: number;
    other: number;
    total: number;
    avgDurationMs: number;
  }>;
  queueThroughput: Array<{
    queue: string;
    completed: number;
    failed: number;
    queued: number;
    running: number;
    avgDurationMs: number;
  }>;
  workerActivity: Array<{
    workerId: string;
    status: string;
    processedCount: number;
    failedCount: number;
    activeJobs: number;
    concurrency: number;
  }>;
}

export interface QueueSummaryItem {
  name: string;
  counts: Record<string, number>;
  total: number;
}

export interface WorkerItem {
  id: string;
  workerId: string;
  hostname: string;
  pid: number;
  queues: string[];
  concurrency: number;
  status: "ONLINE" | "DRAINING" | "OFFLINE";
  activeJobs: number;
  processedCount: number;
  failedCount: number;
  lastHeartbeatAt: string;
}

export interface ScheduleItem {
  id: string;
  name: string;
  jobName: string;
  type: string;
  queue: string;
  cronExpression: string | null;
  intervalMs: number | null;
  timezone: string;
  isActive: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastJobId: string | null;
}

export function getApiBaseUrl(override?: string): string {
  const raw = override ?? import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3001";
  return raw.replace(/\/+$/, "");
}

const AUTH_TOKEN_KEY = "taskforge_jwt";

export function getAuthToken(): string | null {
  return typeof window !== "undefined" ? window.localStorage.getItem(AUTH_TOKEN_KEY) : null;
}

export function setAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(AUTH_TOKEN_KEY, token);
  else window.localStorage.removeItem(AUTH_TOKEN_KEY);
  window.dispatchEvent(new Event("taskforge-auth-changed"));
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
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
  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export const fetchApiHealth = () => apiRequest<ApiHealth>("/health");
export const fetchApiInfo = () => apiRequest<ApiInfo>("/api/v1/info");
export const fetchMetricsSummary = () => apiRequest<DashboardMetrics>("/api/v1/metrics/summary");
export const fetchQueues = () => apiRequest<{ items: QueueSummaryItem[] }>("/api/v1/queues");
export const fetchWorkers = () => apiRequest<{ items: WorkerItem[] }>("/api/v1/workers");

export function fetchJobs(params: { status?: string; search?: string; page?: number }) {
  const sp = new URLSearchParams();
  if (params.status && params.status !== "ALL") sp.set("status", params.status);
  if (params.search?.trim()) sp.set("search", params.search.trim());
  sp.set("page", String(params.page ?? 1));
  sp.set("limit", "20");
  return apiRequest<{
    items: JobItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>(`/api/v1/jobs?${sp.toString()}`);
}

export const fetchJobDetail = (id: string) =>
  apiRequest<{ job: JobItem; events: JobEventItem[] }>(`/api/v1/jobs/${id}`);

export const createJob = (input: {
  name: string;
  type: string;
  queue: string;
  priority: number;
  maxAttempts: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  delayMs?: number;
  scheduledFor?: string;
  idempotencyKey?: string;
  payload: Record<string, unknown>;
}) =>
  apiRequest<{ job: JobItem; deduplicated: boolean }>("/api/v1/jobs", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const fetchSchedules = () =>
  apiRequest<{ items: ScheduleItem[] }>("/api/v1/schedules");

export const createSchedule = (input: {
  name: string;
  jobName: string;
  type: string;
  queue: string;
  cronExpression?: string;
  intervalMs?: number;
  timezone: string;
  payload: Record<string, unknown>;
}) =>
  apiRequest<{ schedule: ScheduleItem }>("/api/v1/schedules", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const pauseSchedule = (id: string) =>
  apiRequest<{ schedule: ScheduleItem }>(`/api/v1/schedules/${id}/pause`, { method: "POST" });

export const resumeSchedule = (id: string) =>
  apiRequest<{ schedule: ScheduleItem }>(`/api/v1/schedules/${id}/resume`, { method: "POST" });

export const deleteSchedule = (id: string) =>
  apiRequest<void>(`/api/v1/schedules/${id}`, { method: "DELETE" });

export const fetchAnalytics = (hours = 24) =>
  apiRequest<AnalyticsResponse>(`/api/v1/analytics?hours=${hours}`);

export const fetchExecutionHistory = (params?: { eventType?: string; page?: number }) => {
  const sp = new URLSearchParams();
  if (params?.eventType && params.eventType !== "ALL") sp.set("eventType", params.eventType);
  sp.set("page", String(params?.page ?? 1));
  sp.set("limit", "40");
  return apiRequest<{
    items: JobEventItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>(`/api/v1/events/history?${sp.toString()}`);
};

export interface WorkflowStepDto {
  id: string;
  stepKey: string;
  name: string;
  jobType: string;
  queue: string;
  payloadTemplate: Record<string, unknown>;
  dependsOn: string[];
}

export interface WorkflowDto {
  id: string;
  name: string;
  description: string;
  version: number;
  isActive: boolean;
  topologicalOrder: string[];
  steps: WorkflowStepDto[];
  createdAt: string;
}

export interface WorkflowExecutionDto {
  id: string;
  workflowId: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  input: Record<string, unknown>;
  stepStatuses: Record<string, string>;
  stepJobIds: Record<string, string>;
  correlationId: string;
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
  createdAt: string;
}

export const fetchWorkflows = () =>
  apiRequest<{ items: WorkflowDto[] }>("/api/v1/workflows");

export const fetchWorkflowDetail = (id: string) =>
  apiRequest<{ workflow: WorkflowDto; executions: WorkflowExecutionDto[] }>(
    `/api/v1/workflows/${id}`,
  );

export const createWorkflow = (input: {
  name: string;
  description: string;
  steps: Array<{
    stepKey: string;
    name: string;
    jobType: string;
    queue: string;
    dependsOn: string[];
    payloadTemplate?: Record<string, unknown>;
  }>;
}) =>
  apiRequest<{ workflow: WorkflowDto }>("/api/v1/workflows", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const executeWorkflow = (id: string, input: Record<string, unknown> = {}) =>
  apiRequest<{ execution: WorkflowExecutionDto }>(`/api/v1/workflows/${id}/execute`, {
    method: "POST",
    body: JSON.stringify({ input }),
  });

export const fetchWorkflowExecution = (executionId: string) =>
  apiRequest<{
    execution: WorkflowExecutionDto;
    workflow: WorkflowDto | null;
    jobs: JobItem[];
  }>(`/api/v1/workflows/executions/${executionId}`);

export const retryWorkflowStep = (executionId: string, stepKey: string) =>
  apiRequest<{ execution: WorkflowExecutionDto; job: JobItem }>(
    `/api/v1/workflows/executions/${executionId}/steps/${encodeURIComponent(stepKey)}/retry`,
    { method: "POST" },
  );

export interface UserDto {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "DEVELOPER" | "VIEWER";
}

export interface ApiKeyDto {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId: string | null;
  createdAt: string;
}

export const registerUser = (input: {
  email: string;
  name: string;
  password: string;
  role?: "ADMIN" | "DEVELOPER" | "VIEWER";
}) =>
  apiRequest<{ token: string; user: UserDto }>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const loginUser = (input: { email: string; password: string }) =>
  apiRequest<{ token: string; user: UserDto }>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });

export const fetchCurrentUser = () =>
  apiRequest<{ user: UserDto; authType: string }>("/api/v1/auth/me");

export const fetchApiKeys = () => apiRequest<{ items: ApiKeyDto[] }>("/api/v1/api-keys");

export const createApiKey = (name: string) =>
  apiRequest<{ apiKey: ApiKeyDto; plaintextKey: string }>("/api/v1/api-keys", {
    method: "POST",
    body: JSON.stringify({ name }),
  });

export const revokeApiKey = async (id: string) => {
  const token = getAuthToken();
  const res = await fetch(`${getApiBaseUrl()}/api/v1/api-keys/${id}`, {
    method: "DELETE",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Failed to revoke key (${res.status})`);
  }
};

export const fetchAuditLogs = () => apiRequest<{ items: AuditLogDto[] }>("/api/v1/audit-logs");

export const fetchPrometheusMetrics = async (): Promise<string> => {
  const res = await fetch(`${getApiBaseUrl()}/metrics`);
  if (!res.ok) throw new Error("Failed to fetch /metrics");
  return res.text();
};

export const retryJob = (id: string) =>
  apiRequest<{ job: JobItem }>(`/api/v1/jobs/${id}/retry`, { method: "POST" });

export const cancelJob = (id: string) =>
  apiRequest<{ job: JobItem }>(`/api/v1/jobs/${id}/cancel`, { method: "POST" });
