import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  CalendarClock,
  Cpu,
  GitBranch,
  History,
  Layers,
  LayoutDashboard,
  ListChecks,
  Moon,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  Sun,
  Trash2,
  XCircle,
} from "lucide-react";
import { AnalyticsCharts } from "./components/AnalyticsCharts";
import { SettingsPanel } from "./components/SettingsPanel";
import { WorkflowsPanel } from "./components/WorkflowsPanel";
import { useEventStream } from "./hooks/useEventStream";
import {
  cancelJob,
  createJob,
  createSchedule,
  deleteSchedule,
  fetchAnalytics,
  fetchApiHealth,
  fetchApiInfo,
  fetchExecutionHistory,
  fetchJobDetail,
  fetchJobs,
  fetchMetricsSummary,
  fetchQueues,
  fetchSchedules,
  fetchWorkers,
  getApiBaseUrl,
  pauseSchedule,
  resumeSchedule,
  retryJob,
  type JobItem,
} from "./lib/api";

type NavSection =
  | "Overview"
  | "Jobs"
  | "Queues"
  | "Workers"
  | "Workflows"
  | "Execution History"
  | "Analytics"
  | "Settings";

const NAV_ITEMS: Array<{ id: NavSection; icon: typeof LayoutDashboard }> = [
  { id: "Overview", icon: LayoutDashboard },
  { id: "Jobs", icon: ListChecks },
  { id: "Queues", icon: Layers },
  { id: "Workers", icon: Cpu },
  { id: "Workflows", icon: GitBranch },
  { id: "Execution History", icon: History },
  { id: "Analytics", icon: BarChart3 },
  { id: "Settings", icon: Settings },
];

const STATUS_BADGE: Record<JobItem["status"], string> = {
  QUEUED: "bg-slate-500/15 text-slate-400 border-slate-500/30",
  RUNNING: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  RETRYING: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  COMPLETED: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  FAILED: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  CANCELLED: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
};

export function App() {
  const queryClient = useQueryClient();
  const [activeNav, setActiveNav] = useState<NavSection>("Overview");
  const [darkMode, setDarkMode] = useState(true);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  // Create job form state
  const [jobName, setJobName] = useState("Welcome Email");
  const [jobType, setJobType] = useState("email.send");
  const [jobQueue, setJobQueue] = useState("taskforge-default");
  const [jobPriority, setJobPriority] = useState(5);
  const [jobMaxAttempts, setJobMaxAttempts] = useState(3);
  const [scheduleMode, setScheduleMode] = useState<"immediate" | "delay" | "scheduled">("immediate");
  const [delaySeconds, setDelaySeconds] = useState(10);
  const [scheduledAtLocal, setScheduledAtLocal] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [jobPayloadText, setJobPayloadText] = useState('{\n  "to": "dev@taskforge.local"\n}');
  const [formError, setFormError] = useState<string | null>(null);

  // Repeatable schedule form state
  const [schedName, setSchedName] = useState("Hourly Digest");
  const [schedCron, setSchedCron] = useState("0 * * * *");
  const [schedTimezone, setSchedTimezone] = useState("UTC");
  const [schedError, setSchedError] = useState<string | null>(null);
  const [historyTypeFilter, setHistoryTypeFilter] = useState("ALL");
  const [analyticsHours, setAnalyticsHours] = useState(24);

  const { connectionState, liveEvents, lastHeartbeatAt } = useEventStream();

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  const healthQuery = useQuery({
    queryKey: ["api-health"],
    queryFn: fetchApiHealth,
    refetchInterval: 10000,
    retry: 1,
  });

  const infoQuery = useQuery({
    queryKey: ["api-info"],
    queryFn: fetchApiInfo,
    retry: 1,
  });

  const metricsQuery = useQuery({
    queryKey: ["metrics-summary"],
    queryFn: fetchMetricsSummary,
    refetchInterval: 4000,
    retry: 1,
  });

  const jobsQuery = useQuery({
    queryKey: ["jobs", statusFilter, searchQuery],
    queryFn: () => fetchJobs({ status: statusFilter, search: searchQuery, page: 1 }),
    refetchInterval: 3000,
    enabled: activeNav === "Jobs" || activeNav === "Overview",
  });

  const jobDetailQuery = useQuery({
    queryKey: ["job-detail", selectedJobId],
    queryFn: () => fetchJobDetail(selectedJobId!),
    enabled: Boolean(selectedJobId),
    refetchInterval: 2500,
  });

  const queuesQuery = useQuery({
    queryKey: ["queues"],
    queryFn: fetchQueues,
    refetchInterval: 5000,
    enabled: activeNav === "Queues",
  });

  const workersQuery = useQuery({
    queryKey: ["workers"],
    queryFn: fetchWorkers,
    refetchInterval: 5000,
    enabled: activeNav === "Workers",
  });

  const schedulesQuery = useQuery({
    queryKey: ["schedules"],
    queryFn: fetchSchedules,
    refetchInterval: 5000,
    enabled: activeNav === "Jobs",
  });

  const analyticsQuery = useQuery({
    queryKey: ["analytics", analyticsHours],
    queryFn: () => fetchAnalytics(analyticsHours),
    refetchInterval: 10000,
    enabled: activeNav === "Overview" || activeNav === "Analytics",
  });

  const historyQuery = useQuery({
    queryKey: ["execution-history", historyTypeFilter],
    queryFn: () => fetchExecutionHistory({ eventType: historyTypeFilter }),
    enabled: activeNav === "Execution History",
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    void queryClient.invalidateQueries({ queryKey: ["metrics-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["job-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["queues"] });
    void queryClient.invalidateQueries({ queryKey: ["schedules"] });
  };

  const createMutation = useMutation({
    mutationFn: createJob,
    onSuccess: (res) => {
      setFormError(null);
      setSelectedJobId(res.job.id);
      refreshAll();
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : "Failed to submit job");
    },
  });

  const retryMutation = useMutation({
    mutationFn: retryJob,
    onSuccess: refreshAll,
  });

  const cancelMutation = useMutation({
    mutationFn: cancelJob,
    onSuccess: refreshAll,
  });

  const createScheduleMutation = useMutation({
    mutationFn: createSchedule,
    onSuccess: () => {
      setSchedError(null);
      refreshAll();
    },
    onError: (err) => {
      setSchedError(err instanceof Error ? err.message : "Failed to create schedule");
    },
  });

  const pauseScheduleMutation = useMutation({
    mutationFn: pauseSchedule,
    onSuccess: refreshAll,
  });

  const resumeScheduleMutation = useMutation({
    mutationFn: resumeSchedule,
    onSuccess: refreshAll,
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: deleteSchedule,
    onSuccess: refreshAll,
  });

  const handleSubmitJob = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    let parsedPayload: Record<string, unknown> = {};
    try {
      parsedPayload = JSON.parse(jobPayloadText || "{}") as Record<string, unknown>;
    } catch {
      setFormError("Payload must be valid JSON");
      return;
    }

    let scheduledFor: string | undefined;
    let delayMs: number | undefined;

    if (scheduleMode === "delay") {
      delayMs = Math.max(0, delaySeconds) * 1000;
    } else if (scheduleMode === "scheduled") {
      if (!scheduledAtLocal) {
        setFormError("Select a target date and time");
        return;
      }
      scheduledFor = new Date(scheduledAtLocal).toISOString();
    }

    createMutation.mutate({
      name: jobName,
      type: jobType,
      queue: jobQueue,
      priority: jobPriority,
      maxAttempts: jobMaxAttempts,
      delayMs,
      scheduledFor,
      idempotencyKey: idempotencyKey.trim() || undefined,
      payload: parsedPayload,
    });
  };

  const handleCreateSchedule = (e: FormEvent) => {
    e.preventDefault();
    setSchedError(null);
    createScheduleMutation.mutate({
      name: schedName,
      jobName: `${schedName} Job`,
      type: jobType,
      queue: jobQueue,
      cronExpression: schedCron,
      timezone: schedTimezone,
      payload: {},
    });
  };

  const apiConnected = healthQuery.isSuccess && healthQuery.data.status === "ok";
  const m = metricsQuery.data;

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      <aside className="w-64 shrink-0 border-r border-border bg-card hidden md:flex flex-col">
        <div className="p-5 border-b border-border flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold">
            TF
          </div>
          <div>
            <div className="font-semibold tracking-tight">TaskForge</div>
            <div className="text-xs text-muted-foreground">MERN + TypeScript</div>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1" aria-label="Primary Navigation">
          {NAV_ITEMS.map(({ id, icon: Icon }) => {
            const active = activeNav === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveNav(id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{id}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-border text-xs text-muted-foreground space-y-1">
          <div>Milestone 6 · v1.0 Ready</div>
          <div>Driver: {infoQuery.data?.queueDriver ?? "—"}</div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-border bg-card px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold">{activeNav}</h1>
            <span className="hidden sm:inline-block text-xs text-muted-foreground">
              Reliable Background Jobs. Intelligent Workflow Orchestration.
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-border text-xs font-medium"
              title={
                lastHeartbeatAt
                  ? `Last SSE heartbeat: ${new Date(lastHeartbeatAt).toLocaleTimeString()}`
                  : "SSE Event Stream"
              }
            >
              <Radio
                className={`h-3.5 w-3.5 ${
                  connectionState === "connected"
                    ? "text-emerald-500"
                    : connectionState === "reconnecting"
                      ? "text-amber-400 animate-pulse"
                      : "text-rose-500"
                }`}
              />
              <span>
                {connectionState === "connected"
                  ? "SSE Live"
                  : connectionState === "reconnecting"
                    ? "SSE Reconnecting"
                    : "SSE Offline"}
              </span>
            </div>

            <div
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-border text-xs font-medium"
              title={`API Target: ${getApiBaseUrl()}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  healthQuery.isLoading
                    ? "bg-amber-400 animate-pulse"
                    : apiConnected
                      ? "bg-emerald-500"
                      : "bg-rose-500"
                }`}
              />
              <span>
                {healthQuery.isLoading
                  ? "Checking API..."
                  : apiConnected
                    ? `API Online (${healthQuery.data.version})`
                    : "API Offline"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label="Toggle color theme"
              className="p-2 rounded-md border border-border hover:bg-muted transition-colors"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 space-y-6">
          {activeNav === "Overview" && (
            <>
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: "Total Jobs", value: m ? String(m.totalJobs) : "—" },
                  { label: "Active / Running", value: m ? String(m.activeJobs) : "—" },
                  { label: "Queued Waiting", value: m ? String(m.queuedJobs) : "—" },
                  { label: "Completed", value: m ? String(m.completedJobs) : "—" },
                  { label: "Failed", value: m ? String(m.failedJobs) : "—" },
                  { label: "Active Workers", value: m ? String(m.activeWorkers) : "—" },
                  {
                    label: "Success Rate",
                    value: m?.successRate !== null && m ? `${m.successRate}%` : "—",
                  },
                  {
                    label: "Avg Duration",
                    value: m?.avgDurationMs !== null && m ? `${m.avgDurationMs} ms` : "—",
                  },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-lg border border-border bg-card p-5">
                    <div className="flex items-center justify-between text-xs uppercase tracking-wider text-muted-foreground">
                      <span>{stat.label}</span>
                      <Activity className="h-3.5 w-3.5" />
                    </div>
                    <div className="mt-2 text-2xl font-semibold">{stat.value}</div>
                  </div>
                ))}
              </section>

              <section className="rounded-lg border border-border bg-card p-5 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">Live MongoDB & SSE Telemetry</h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    Real-time counters and charts update automatically via{" "}
                    <code>GET /api/v1/events</code> as workers process jobs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveNav("Jobs")}
                  className="px-3 py-2 rounded-md bg-primary text-primary-foreground text-xs font-medium"
                >
                  Open Job Explorer
                </button>
              </section>

              {analyticsQuery.data && <AnalyticsCharts data={analyticsQuery.data} compact />}

              <section className="rounded-lg border border-border bg-card p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Live Execution Event Stream (SSE)</h2>
                  <span className="text-xs text-muted-foreground">
                    Showing latest {liveEvents.length} streamed events
                  </span>
                </div>
                {liveEvents.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">
                    Listening for live job and worker events on <code>/api/v1/events</code>...
                  </p>
                ) : (
                  <ul className="divide-y divide-border text-xs max-h-56 overflow-auto">
                    {liveEvents.slice(0, 12).map((ev) => (
                      <li key={ev.id} className="py-2 flex items-center justify-between gap-3">
                        <span>
                          <strong className="font-mono">{ev.eventType}</strong> — {ev.message}
                        </span>
                        <span className="text-muted-foreground shrink-0">
                          {new Date(ev.createdAt).toLocaleTimeString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          {activeNav === "Jobs" && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              <section className="rounded-lg border border-border bg-card p-5 space-y-4">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Plus className="h-4 w-4" /> Submit Background Job
                </h2>
                <form onSubmit={handleSubmitJob} className="space-y-3 text-sm">
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1">Job Name</label>
                    <input
                      value={jobName}
                      onChange={(e) => setJobName(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-muted-foreground mb-1">Handler Type</label>
                      <select
                        value={jobType}
                        onChange={(e) => setJobType(e.target.value)}
                        className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm"
                      >
                        {(infoQuery.data?.capabilities.jobTypes ?? [
                          "email.send",
                          "report.generate",
                          "data.process",
                          "image.process",
                          "notification.schedule",
                        ]).map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-muted-foreground mb-1">Queue</label>
                      <select
                        value={jobQueue}
                        onChange={(e) => setJobQueue(e.target.value)}
                        className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm"
                      >
                        {(infoQuery.data?.capabilities.queues ?? ["taskforge-default"]).map((q) => (
                          <option key={q} value={q}>
                            {q}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-muted-foreground mb-1">
                        Priority (1–10)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={jobPriority}
                        onChange={(e) => setJobPriority(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted-foreground mb-1">
                        Max Attempts
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={jobMaxAttempts}
                        onChange={(e) => setJobMaxAttempts(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-muted-foreground mb-1">Execution</label>
                      <select
                        value={scheduleMode}
                        onChange={(e) =>
                          setScheduleMode(e.target.value as "immediate" | "delay" | "scheduled")
                        }
                        className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm"
                      >
                        <option value="immediate">Immediate</option>
                        <option value="delay">Delayed</option>
                        <option value="scheduled">Scheduled Time</option>
                      </select>
                    </div>
                    {scheduleMode === "delay" && (
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">
                          Delay (seconds)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={delaySeconds}
                          onChange={(e) => setDelaySeconds(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm"
                        />
                      </div>
                    )}
                    {scheduleMode === "scheduled" && (
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">
                          Run At (Local → UTC)
                        </label>
                        <input
                          type="datetime-local"
                          value={scheduledAtLocal}
                          onChange={(e) => setScheduledAtLocal(e.target.value)}
                          className="w-full px-3 py-2 rounded-md border border-border bg-background text-xs"
                        />
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1">
                      Idempotency Key (optional)
                    </label>
                    <input
                      placeholder="e.g. order-1042-welcome"
                      value={idempotencyKey}
                      onChange={(e) => setIdempotencyKey(e.target.value)}
                      className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1">JSON Payload</label>
                    <textarea
                      rows={4}
                      value={jobPayloadText}
                      onChange={(e) => setJobPayloadText(e.target.value)}
                      className="w-full px-3 py-2 rounded-md border border-border bg-background font-mono text-xs"
                    />
                  </div>
                  {formError && <p className="text-xs text-rose-400">{formError}</p>}
                  <button
                    type="submit"
                    disabled={createMutation.isPending}
                    className="w-full py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-60"
                  >
                    {createMutation.isPending ? "Submitting..." : "Enqueue Job"}
                  </button>
                </form>
              </section>

              <section className="xl:col-span-2 space-y-4">
                <div className="rounded-lg border border-border bg-card p-4 flex flex-wrap items-center gap-3 justify-between">
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      placeholder="Search jobs..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="px-3 py-1.5 rounded-md border border-border bg-background text-sm"
                    />
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-md border border-border bg-background text-sm"
                    >
                      {["ALL", "QUEUED", "RUNNING", "RETRYING", "COMPLETED", "FAILED", "CANCELLED"].map(
                        (s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={refreshAll}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border text-xs hover:bg-muted"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Refresh
                  </button>
                </div>

                <div className="rounded-lg border border-border bg-card overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Job</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Attempts</th>
                        <th className="px-4 py-3">Duration</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {jobsQuery.isLoading ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                            Loading jobs...
                          </td>
                        </tr>
                      ) : (jobsQuery.data?.items.length ?? 0) === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                            No jobs match the current filter. Submit one on the left to begin.
                          </td>
                        </tr>
                      ) : (
                        jobsQuery.data?.items.map((job) => (
                          <tr
                            key={job.id}
                            onClick={() => setSelectedJobId(job.id)}
                            className={`cursor-pointer hover:bg-muted/50 ${
                              selectedJobId === job.id ? "bg-muted/60" : ""
                            }`}
                          >
                            <td className="px-4 py-3 font-medium">{job.name}</td>
                            <td className="px-4 py-3 font-mono text-xs">{job.type}</td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full border text-xs font-medium ${STATUS_BADGE[job.status]}`}
                              >
                                {job.status}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              {job.attemptCount}/{job.maxAttempts}
                            </td>
                            <td className="px-4 py-3">
                              {job.durationMs !== null ? `${job.durationMs} ms` : "—"}
                            </td>
                            <td
                              className="px-4 py-3 text-right space-x-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {job.status === "FAILED" && (
                                <button
                                  type="button"
                                  onClick={() => retryMutation.mutate(job.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-xs hover:bg-muted"
                                >
                                  <RotateCcw className="h-3 w-3" /> Retry
                                </button>
                              )}
                              {(job.status === "QUEUED" || job.status === "RETRYING") && (
                                <button
                                  type="button"
                                  onClick={() => cancelMutation.mutate(job.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-xs hover:bg-muted"
                                >
                                  <XCircle className="h-3 w-3" /> Cancel
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {selectedJobId && jobDetailQuery.data && (
                  <div className="rounded-lg border border-border bg-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold">
                        Job Details · {jobDetailQuery.data.job.name}
                      </h3>
                      <span className="text-xs font-mono text-muted-foreground">
                        {jobDetailQuery.data.job.id}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div>
                        <div className="text-muted-foreground mb-1">Payload</div>
                        <pre className="p-3 rounded bg-muted overflow-auto max-h-40">
                          {JSON.stringify(jobDetailQuery.data.job.payload, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <div className="text-muted-foreground mb-1">
                          {jobDetailQuery.data.job.error ? "Error" : "Result"}
                        </div>
                        <pre className="p-3 rounded bg-muted overflow-auto max-h-40">
                          {JSON.stringify(
                            jobDetailQuery.data.job.error ?? jobDetailQuery.data.job.result ?? null,
                            null,
                            2,
                          )}
                        </pre>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground mb-1">
                        Execution Timeline ({jobDetailQuery.data.events.length} events)
                      </div>
                      <ul className="space-y-1 text-xs">
                        {jobDetailQuery.data.events.map((ev) => (
                          <li key={ev.id} className="flex justify-between border-b border-border/50 py-1">
                            <span>
                              <strong className="font-mono">{ev.eventType}</strong> — {ev.message}
                            </span>
                            <span className="text-muted-foreground">
                              {new Date(ev.createdAt).toLocaleTimeString()}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}

                <div className="rounded-lg border border-border bg-card p-5 space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h3 className="text-sm font-semibold flex items-center gap-2">
                      <CalendarClock className="h-4 w-4" /> Repeatable Cron Schedules
                    </h3>
                    <span className="text-xs text-muted-foreground">
                      Evaluated in selected IANA timezone; stored in UTC
                    </span>
                  </div>

                  <form
                    onSubmit={handleCreateSchedule}
                    className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-sm"
                  >
                    <input
                      placeholder="Schedule name"
                      value={schedName}
                      onChange={(e) => setSchedName(e.target.value)}
                      required
                      className="px-3 py-1.5 rounded-md border border-border bg-background text-sm"
                    />
                    <input
                      placeholder="Cron (e.g. */5 * * * *)"
                      value={schedCron}
                      onChange={(e) => setSchedCron(e.target.value)}
                      required
                      className="px-3 py-1.5 rounded-md border border-border bg-background font-mono text-xs"
                    />
                    <input
                      placeholder="Timezone (e.g. UTC)"
                      value={schedTimezone}
                      onChange={(e) => setSchedTimezone(e.target.value)}
                      required
                      className="px-3 py-1.5 rounded-md border border-border bg-background text-sm"
                    />
                    <button
                      type="submit"
                      disabled={createScheduleMutation.isPending}
                      className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium"
                    >
                      Add Schedule
                    </button>
                  </form>
                  {schedError && <p className="text-xs text-rose-400">{schedError}</p>}

                  <div className="divide-y divide-border text-xs">
                    {(schedulesQuery.data?.items.length ?? 0) === 0 ? (
                      <div className="py-4 text-muted-foreground text-center">
                        No repeatable schedules configured yet.
                      </div>
                    ) : (
                      schedulesQuery.data?.items.map((s) => (
                        <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                          <div>
                            <div className="font-medium text-sm">
                              {s.name}{" "}
                              <span className="font-mono text-xs text-muted-foreground">
                                ({s.cronExpression ?? `${s.intervalMs}ms`} · {s.timezone})
                              </span>
                            </div>
                            <div className="text-muted-foreground">
                              Next: {new Date(s.nextRunAt).toLocaleString()} · Status:{" "}
                              {s.isActive ? "Active" : "Paused"}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {s.isActive ? (
                              <button
                                type="button"
                                onClick={() => pauseScheduleMutation.mutate(s.id)}
                                className="p-1.5 rounded border border-border hover:bg-muted"
                                title="Pause schedule"
                              >
                                <Pause className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => resumeScheduleMutation.mutate(s.id)}
                                className="p-1.5 rounded border border-border hover:bg-muted"
                                title="Resume schedule"
                              >
                                <Play className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => deleteScheduleMutation.mutate(s.id)}
                              className="p-1.5 rounded border border-border hover:bg-muted text-rose-400"
                              title="Delete schedule"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeNav === "Queues" && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {queuesQuery.isLoading ? (
                <div className="text-sm text-muted-foreground">Loading queues...</div>
              ) : (
                queuesQuery.data?.items.map((q) => (
                  <div key={q.name} className="rounded-lg border border-border bg-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-semibold">{q.name}</span>
                      <span className="text-xs text-muted-foreground">Total: {q.total}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {Object.entries(q.counts).map(([status, count]) => (
                        <div key={status} className="p-2 rounded bg-muted/60">
                          <div className="text-muted-foreground">{status}</div>
                          <div className="text-base font-semibold">{count}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </section>
          )}

          {activeNav === "Workers" && (
            <section className="rounded-lg border border-border bg-card overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Worker ID</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Host / PID</th>
                    <th className="px-4 py-3">Processed</th>
                    <th className="px-4 py-3">Failed</th>
                    <th className="px-4 py-3">Last Heartbeat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {workersQuery.isLoading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        Loading workers...
                      </td>
                    </tr>
                  ) : (workersQuery.data?.items.length ?? 0) === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        No active workers registered yet. Start <code>pnpm --filter @taskforge/worker dev</code>.
                      </td>
                    </tr>
                  ) : (
                    workersQuery.data?.items.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-3 font-mono">{w.workerId}</td>
                        <td className="px-4 py-3">{w.status}</td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          {w.hostname} ({w.pid})
                        </td>
                        <td className="px-4 py-3">{w.processedCount}</td>
                        <td className="px-4 py-3">{w.failedCount}</td>
                        <td className="px-4 py-3 text-xs">
                          {new Date(w.lastHeartbeatAt).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </section>
          )}

          {activeNav === "Execution History" && (
            <section className="space-y-4">
              <div className="rounded-lg border border-border bg-card p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <label className="text-xs text-muted-foreground">Event Type</label>
                  <select
                    value={historyTypeFilter}
                    onChange={(e) => setHistoryTypeFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-md border border-border bg-background text-sm"
                  >
                    {[
                      "ALL",
                      "JOB_QUEUED",
                      "JOB_STARTED",
                      "JOB_COMPLETED",
                      "JOB_RETRY_SCHEDULED",
                      "JOB_FAILED",
                      "JOB_CANCELLED",
                      "JOB_MANUAL_RETRY",
                      "JOB_LEASE_RECOVERED",
                      "SCHEDULE_TRIGGERED",
                    ].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="text-xs text-muted-foreground">
                  Total recorded: {historyQuery.data?.pagination.total ?? 0}
                </span>
              </div>

              <div className="rounded-lg border border-border bg-card overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">Timestamp</th>
                      <th className="px-4 py-3">Event</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Worker</th>
                      <th className="px-4 py-3">Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {historyQuery.isLoading ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                          Loading execution history...
                        </td>
                      </tr>
                    ) : (historyQuery.data?.items.length ?? 0) === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                          No execution events found yet.
                        </td>
                      </tr>
                    ) : (
                      historyQuery.data?.items.map((ev) => (
                        <tr key={ev.id}>
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            {new Date(ev.createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs">{ev.eventType}</td>
                          <td className="px-4 py-3 text-xs">{ev.status ?? "—"}</td>
                          <td className="px-4 py-3 font-mono text-xs">{ev.workerId ?? "api"}</td>
                          <td className="px-4 py-3 text-xs">{ev.message}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeNav === "Analytics" && (
            <section className="space-y-4">
              <div className="rounded-lg border border-border bg-card p-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Live Platform Analytics</h2>
                <select
                  value={analyticsHours}
                  onChange={(e) => setAnalyticsHours(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-md border border-border bg-background text-sm"
                >
                  <option value={6}>Last 6 hours</option>
                  <option value={12}>Last 12 hours</option>
                  <option value={24}>Last 24 hours</option>
                  <option value={72}>Last 72 hours</option>
                </select>
              </div>
              {analyticsQuery.isLoading ? (
                <div className="text-sm text-muted-foreground">Loading analytics...</div>
              ) : analyticsQuery.data ? (
                <AnalyticsCharts data={analyticsQuery.data} />
              ) : (
                <div className="text-sm text-rose-400">Failed to load analytics.</div>
              )}
            </section>
          )}

          {activeNav === "Workflows" && <WorkflowsPanel />}

          {activeNav === "Settings" && <SettingsPanel />}
        </main>
      </div>
    </div>
  );
}

export default App;
