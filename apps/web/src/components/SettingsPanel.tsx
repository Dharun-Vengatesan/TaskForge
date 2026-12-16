import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import {
  createApiKey,
  fetchApiKeys,
  fetchAuditLogs,
  fetchCurrentUser,
  fetchPrometheusMetrics,
  getAuthToken,
  loginUser,
  registerUser,
  revokeApiKey,
  setAuthToken,
} from "../lib/api";

export function SettingsPanel() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => getAuthToken());
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState(import.meta.env.DEV ? "admin@taskforge.local" : "");
  const [name, setName] = useState(import.meta.env.DEV ? "TaskForge Admin" : "");
  const [password, setPassword] = useState(import.meta.env.DEV ? "TaskForgeAdmin123!" : "");
  const [authError, setAuthError] = useState<string | null>(null);
  const [keyName, setKeyName] = useState("Local CLI Key");
  const [newPlaintextKey, setNewPlaintextKey] = useState<string | null>(null);

  const meQuery = useQuery({
    queryKey: ["auth-me", token],
    queryFn: fetchCurrentUser,
    enabled: Boolean(token),
    retry: false,
  });

  const keysQuery = useQuery({
    queryKey: ["api-keys", token],
    queryFn: fetchApiKeys,
    enabled: Boolean(token) && meQuery.isSuccess,
  });

  const auditQuery = useQuery({
    queryKey: ["audit-logs", token],
    queryFn: fetchAuditLogs,
    enabled: Boolean(token) && meQuery.data?.user.role === "ADMIN",
  });

  const metricsQuery = useQuery({
    queryKey: ["prometheus-metrics"],
    queryFn: fetchPrometheusMetrics,
    refetchInterval: 10000,
  });

  const authMutation = useMutation({
    mutationFn: () =>
      authMode === "login"
        ? loginUser({ email, password })
        : registerUser({ email, name, password, role: "ADMIN" }),
    onSuccess: (res) => {
      setAuthError(null);
      setAuthToken(res.token);
      setToken(res.token);
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    },
    onError: (err) => {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    },
  });

  const createKeyMutation = useMutation({
    mutationFn: () => createApiKey(keyName),
    onSuccess: (res) => {
      setNewPlaintextKey(res.plaintextKey);
      void queryClient.invalidateQueries({ queryKey: ["api-keys"] });
      void queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: revokeApiKey,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["api-keys"] });
      void queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });

  const handleLogout = () => {
    setAuthToken(null);
    setToken(null);
    setNewPlaintextKey(null);
  };

  const handleSubmitAuth = (e: FormEvent) => {
    e.preventDefault();
    authMutation.mutate();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <section className="rounded-lg border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" /> Authentication & RBAC
          </h2>
          {meQuery.data && (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border text-xs hover:bg-muted"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          )}
        </div>

        {meQuery.data ? (
          <div className="p-4 rounded-md border border-border bg-background space-y-1 text-sm">
            <div className="font-medium">{meQuery.data.user.name}</div>
            <div className="text-xs text-muted-foreground">{meQuery.data.user.email}</div>
            <div className="text-xs">
              Role: <span className="font-mono font-semibold">{meQuery.data.user.role}</span>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitAuth} className="space-y-3 text-sm">
            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className={`px-3 py-1 rounded border ${
                  authMode === "login" ? "bg-primary text-primary-foreground border-primary" : "border-border"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("register")}
                className={`px-3 py-1 rounded border ${
                  authMode === "register" ? "bg-primary text-primary-foreground border-primary" : "border-border"
                }`}
              >
                Register
              </button>
            </div>
            {authMode === "register" && (
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full Name"
                required
                className="w-full px-3 py-1.5 rounded border border-border bg-background"
              />
            )}
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              required
              className="w-full px-3 py-1.5 rounded border border-border bg-background"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              required
              className="w-full px-3 py-1.5 rounded border border-border bg-background"
            />
            {authError && <p className="text-xs text-rose-400">{authError}</p>}
            <button
              type="submit"
              disabled={authMutation.isPending}
              className="w-full py-2 rounded bg-primary text-primary-foreground text-xs font-medium"
            >
              {authMode === "login" ? "Sign In" : "Create Account"}
            </button>
          </form>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-5 space-y-4">
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <KeyRound className="h-4 w-4" /> Programmatic API Keys
        </h2>
        {!meQuery.data ? (
          <p className="text-xs text-muted-foreground">
            Sign in on the left to create and revoke <code>x-api-key</code> credentials.
          </p>
        ) : (
          <>
            <div className="flex gap-2">
              <input
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Key name"
                className="flex-1 px-3 py-1.5 rounded border border-border bg-background text-sm"
              />
              <button
                type="button"
                onClick={() => createKeyMutation.mutate()}
                className="px-3 py-1.5 rounded bg-primary text-primary-foreground text-xs font-medium"
              >
                Create Key
              </button>
            </div>
            {newPlaintextKey && (
              <div className="p-3 rounded border border-emerald-500/40 bg-emerald-500/10 text-xs space-y-1">
                <div className="font-semibold">Copy your new API key (shown once):</div>
                <code className="block break-all font-mono">{newPlaintextKey}</code>
              </div>
            )}
            <ul className="divide-y divide-border text-xs">
              {(keysQuery.data?.items ?? []).map((k) => (
                <li key={k.id} className="py-2 flex items-center justify-between">
                  <div>
                    <div className="font-medium">{k.name}</div>
                    <div className="text-muted-foreground font-mono">
                      {k.keyPrefix}… · {k.revokedAt ? "Revoked" : "Active"}
                    </div>
                  </div>
                  {!k.revokedAt && (
                    <button
                      type="button"
                      onClick={() => revokeKeyMutation.mutate(k.id)}
                      className="p-1.5 rounded border border-border hover:bg-muted text-rose-400"
                      title="Revoke API key"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-5 space-y-3">
        <h2 className="text-sm font-semibold">Prometheus Metrics (/metrics)</h2>
        <pre className="p-3 rounded bg-muted text-xs overflow-auto max-h-60 font-mono">
          {metricsQuery.data ?? "Loading Prometheus exposition..."}
        </pre>
      </section>

      <section className="rounded-lg border border-border bg-card p-5 space-y-3">
        <h2 className="text-sm font-semibold">Admin Audit Logs</h2>
        {meQuery.data?.user.role !== "ADMIN" ? (
          <p className="text-xs text-muted-foreground">
            Sign in with an <code>ADMIN</code> account to inspect administrative audit records.
          </p>
        ) : (
          <ul className="divide-y divide-border text-xs max-h-60 overflow-auto">
            {(auditQuery.data?.items ?? []).map((log) => (
              <li key={log.id} className="py-2 flex justify-between gap-2">
                <span>
                  <strong className="font-mono">{log.action}</strong> ({log.resourceType})
                </span>
                <span className="text-muted-foreground">
                  {new Date(log.createdAt).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
