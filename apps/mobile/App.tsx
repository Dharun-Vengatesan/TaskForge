import { useState } from "react";
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StatusBar } from "expo-status-bar";
import {
  Platform,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { getDefaultApiBaseUrl, mobileApi, type JobStatus } from "./src/api";
import { COLORS, styles } from "./src/styles";

const queryClient = new QueryClient();

type MobileTab = "Overview" | "Jobs" | "Workflows" | "Settings";

const STATUS_COLOR: Record<JobStatus, string> = {
  QUEUED: COLORS.muted,
  RUNNING: COLORS.primary,
  RETRYING: COLORS.warning,
  COMPLETED: COLORS.success,
  FAILED: COLORS.danger,
  CANCELLED: COLORS.muted,
};

function TaskForgeMobileShell() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<MobileTab>("Overview");
  const [apiUrl, setApiUrl] = useState(() => getDefaultApiBaseUrl(Platform.OS));
  const [token, setToken] = useState<string | null>(null);
  const [userLabel, setUserLabel] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Settings form state (pre-filled only in dev mode; empty in production bundles)
  const isDev = typeof __DEV__ !== "undefined" && __DEV__;
  const [email, setEmail] = useState(isDev ? "admin@taskforge.local" : "");
  const [password, setPassword] = useState(isDev ? "TaskForgeAdmin123!" : "");
  const [authError, setAuthError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const healthQuery = useQuery({
    queryKey: ["mobile-health", apiUrl],
    queryFn: () => mobileApi.health(apiUrl),
    refetchInterval: 10000,
    retry: 1,
  });

  const metricsQuery = useQuery({
    queryKey: ["mobile-metrics", apiUrl, token],
    queryFn: () => mobileApi.metrics(apiUrl, token),
    refetchInterval: 5000,
  });

  const jobsQuery = useQuery({
    queryKey: ["mobile-jobs", apiUrl, token, statusFilter],
    queryFn: () => mobileApi.jobs(apiUrl, token, statusFilter),
    enabled: tab === "Jobs",
    refetchInterval: 4000,
  });

  const workersQuery = useQuery({
    queryKey: ["mobile-workers", apiUrl, token],
    queryFn: () => mobileApi.workers(apiUrl, token),
    enabled: tab === "Workflows" || tab === "Overview",
    refetchInterval: 6000,
  });

  const workflowsQuery = useQuery({
    queryKey: ["mobile-workflows", apiUrl, token],
    queryFn: () => mobileApi.workflows(apiUrl, token),
    enabled: tab === "Workflows",
  });

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ["mobile-health"] });
    void qc.invalidateQueries({ queryKey: ["mobile-metrics"] });
    void qc.invalidateQueries({ queryKey: ["mobile-jobs"] });
    void qc.invalidateQueries({ queryKey: ["mobile-workers"] });
    void qc.invalidateQueries({ queryKey: ["mobile-workflows"] });
  };

  const quickJobMutation = useMutation({
    mutationFn: () =>
      mobileApi.createJob(apiUrl, token, {
        name: `Mobile Triggered Report (${new Date().toLocaleTimeString()})`,
        type: "report.generate",
        payload: { format: "csv", rows: 150, source: "mobile-app" },
      }),
    onSuccess: () => {
      setFeedback("Report job queued successfully.");
      refreshAll();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : "Failed to queue job"),
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) => mobileApi.retryJob(apiUrl, token, id),
    onSuccess: refreshAll,
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => mobileApi.cancelJob(apiUrl, token, id),
    onSuccess: refreshAll,
  });

  const execWorkflowMutation = useMutation({
    mutationFn: (id: string) => mobileApi.executeWorkflow(apiUrl, token, id),
    onSuccess: (res) => {
      setFeedback(`Workflow execution started (${res.execution.status})`);
      refreshAll();
    },
  });

  const loginMutation = useMutation({
    mutationFn: () => mobileApi.login(apiUrl, email, password),
    onSuccess: (res) => {
      setAuthError(null);
      setToken(res.token);
      setUserLabel(`${res.user.name} (${res.user.role})`);
    },
    onError: (err) => setAuthError(err instanceof Error ? err.message : "Login failed"),
  });

  const online = healthQuery.isSuccess && healthQuery.data.status === "ok";
  const m = metricsQuery.data;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>TaskForge Mobile</Text>
          <Text style={styles.subtitle}>On-Call Ops & Orchestration Companion</Text>
        </View>
        <View style={styles.pill}>
          <View
            style={[
              styles.dot,
              { backgroundColor: online ? COLORS.success : COLORS.danger },
            ]}
          />
          <Text style={{ color: COLORS.text, fontSize: 11, fontWeight: "600" }}>
            {online ? "API Online" : "Offline"}
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={metricsQuery.isFetching || jobsQuery.isFetching}
            onRefresh={refreshAll}
            tintColor={COLORS.primary}
          />
        }
      >
        {feedback && (
          <View style={[styles.card, { borderColor: COLORS.primary }]}>
            <Text style={{ color: COLORS.text, fontSize: 12 }}>{feedback}</Text>
          </View>
        )}

        {tab === "Overview" && (
          <>
            <View style={styles.grid}>
              {[
                { label: "Total Jobs", value: m ? String(m.totalJobs) : "—" },
                { label: "Running", value: m ? String(m.activeJobs) : "—" },
                { label: "Queued", value: m ? String(m.queuedJobs) : "—" },
                { label: "Failed", value: m ? String(m.failedJobs) : "—" },
                { label: "Completed", value: m ? String(m.completedJobs) : "—" },
                { label: "Workers", value: m ? String(m.activeWorkers) : "—" },
              ].map((stat) => (
                <View key={stat.label} style={styles.statCard}>
                  <Text style={styles.statLabel}>{stat.label}</Text>
                  <Text style={styles.statValue}>{stat.value}</Text>
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Quick Incident & Ops Actions</Text>
              <Text style={styles.cardMeta}>
                Trigger background jobs or jump directly to failed jobs for triage.
              </Text>
              <View style={[styles.row, { marginTop: 12 }]}>
                <Pressable
                  style={[styles.btn, { flex: 1 }]}
                  onPress={() => quickJobMutation.mutate()}
                >
                  <Text style={styles.btnText}>Trigger Report Job</Text>
                </Pressable>
                <Pressable
                  style={[styles.btnSecondary, { flex: 1 }]}
                  onPress={() => {
                    setStatusFilter("FAILED");
                    setTab("Jobs");
                  }}
                >
                  <Text style={styles.btnText}>Triage Failed</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Active Workers</Text>
              {(workersQuery.data?.items ?? []).length === 0 ? (
                <Text style={styles.cardMeta}>No workers registered yet.</Text>
              ) : (
                workersQuery.data?.items.map((w) => (
                  <View key={w.id} style={[styles.row, { marginTop: 8 }]}>
                    <Text style={{ color: COLORS.text, fontSize: 13 }}>{w.workerId}</Text>
                    <Text
                      style={{
                        color: w.status === "ONLINE" ? COLORS.success : COLORS.muted,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      {w.status} ({w.processedCount} done)
                    </Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}

        {tab === "Jobs" && (
          <>
            <View style={styles.chipRow}>
              {["ALL", "FAILED", "QUEUED", "RUNNING", "COMPLETED"].map((s) => {
                const active = statusFilter === s;
                return (
                  <Pressable
                    key={s}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setStatusFilter(s)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{s}</Text>
                  </Pressable>
                );
              })}
            </View>

            {(jobsQuery.data?.items ?? []).length === 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardMeta}>No jobs found for filter "{statusFilter}".</Text>
              </View>
            ) : (
              jobsQuery.data?.items.map((job) => (
                <View key={job.id} style={styles.card}>
                  <View style={styles.row}>
                    <Text style={[styles.cardTitle, { flex: 1 }]}>{job.name}</Text>
                    <Text
                      style={{
                        color: STATUS_COLOR[job.status],
                        fontSize: 12,
                        fontWeight: "700",
                      }}
                    >
                      {job.status}
                    </Text>
                  </View>
                  <Text style={styles.cardMeta}>
                    {job.type} · Attempt {job.attemptCount}/{job.maxAttempts}
                    {job.durationMs !== null ? ` · ${job.durationMs}ms` : ""}
                  </Text>
                  {job.error && <Text style={styles.errorText}>{job.error.message}</Text>}
                  {(job.status === "FAILED" ||
                    job.status === "QUEUED" ||
                    job.status === "RETRYING") && (
                    <View style={[styles.row, { marginTop: 10, justifyContent: "flex-end" }]}>
                      {job.status === "FAILED" && (
                        <Pressable
                          style={styles.btnSecondary}
                          onPress={() => retryMutation.mutate(job.id)}
                        >
                          <Text style={styles.btnText}>Retry</Text>
                        </Pressable>
                      )}
                      {(job.status === "QUEUED" || job.status === "RETRYING") && (
                        <Pressable
                          style={styles.btnSecondary}
                          onPress={() => cancelMutation.mutate(job.id)}
                        >
                          <Text style={styles.btnText}>Cancel</Text>
                        </Pressable>
                      )}
                    </View>
                  )}
                </View>
              ))
            )}
          </>
        )}

        {tab === "Workflows" && (
          <>
            {(workflowsQuery.data?.items ?? []).length === 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardMeta}>
                  No workflows saved yet. Run `pnpm seed` or create one in the Web dashboard.
                </Text>
              </View>
            ) : (
              workflowsQuery.data?.items.map((wf) => (
                <View key={wf.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{wf.name}</Text>
                  <Text style={styles.cardMeta}>{wf.topologicalOrder.join(" → ")}</Text>
                  <Pressable
                    style={[styles.btn, { marginTop: 10 }]}
                    onPress={() => execWorkflowMutation.mutate(wf.id)}
                  >
                    <Text style={styles.btnText}>Execute Workflow</Text>
                  </Pressable>
                </View>
              ))
            )}
          </>
        )}

        {tab === "Settings" && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Backend API URL</Text>
              <Text style={styles.cardMeta}>
                Use your PC's LAN IP (e.g. http://192.168.1.10:3001) when scanning via Expo Go on
                a physical phone.
              </Text>
              <TextInput
                value={apiUrl}
                onChangeText={setApiUrl}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, { marginTop: 10 }]}
              />
              <Pressable style={styles.btnSecondary} onPress={refreshAll}>
                <Text style={styles.btnText}>Test Connection</Text>
              </Pressable>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Account Authentication</Text>
              {userLabel ? (
                <View style={{ marginTop: 8 }}>
                  <Text style={{ color: COLORS.success, fontSize: 13 }}>
                    Signed in as {userLabel}
                  </Text>
                  <Pressable
                    style={[styles.btnSecondary, { marginTop: 10 }]}
                    onPress={() => {
                      setToken(null);
                      setUserLabel(null);
                    }}
                  >
                    <Text style={styles.btnText}>Sign Out</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={{ marginTop: 10 }}>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    placeholder="Email"
                    placeholderTextColor={COLORS.muted}
                    style={styles.input}
                  />
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    placeholder="Password"
                    placeholderTextColor={COLORS.muted}
                    style={styles.input}
                  />
                  {authError && <Text style={styles.errorText}>{authError}</Text>}
                  <Pressable
                    style={[styles.btn, { marginTop: 6 }]}
                    onPress={() => loginMutation.mutate()}
                  >
                    <Text style={styles.btnText}>Sign In</Text>
                  </Pressable>
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>

      <View style={styles.tabBar}>
        {(["Overview", "Jobs", "Workflows", "Settings"] as const).map((item) => (
          <Pressable key={item} style={styles.tabItem} onPress={() => setTab(item)}>
            <Text style={[styles.tabText, tab === item && styles.tabTextActive]}>{item}</Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TaskForgeMobileShell />
    </QueryClientProvider>
  );
}
