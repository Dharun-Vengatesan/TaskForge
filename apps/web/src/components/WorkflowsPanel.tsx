import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, Play, Plus, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import {
  createWorkflow,
  executeWorkflow,
  fetchWorkflowDetail,
  fetchWorkflowExecution,
  fetchWorkflows,
  retryWorkflowStep,
} from "../lib/api";

interface DraftStep {
  stepKey: string;
  name: string;
  jobType: string;
  queue: string;
  dependsOn: string[];
}

const ORDER_PROCESSING_STEPS: DraftStep[] = [
  {
    stepKey: "validate-order",
    name: "Validate Order",
    jobType: "data.process",
    queue: "taskforge-default",
    dependsOn: [],
  },
  {
    stepKey: "process-payment",
    name: "Process Payment",
    jobType: "data.process",
    queue: "taskforge-default",
    dependsOn: ["validate-order"],
  },
  {
    stepKey: "generate-invoice",
    name: "Generate Invoice",
    jobType: "report.generate",
    queue: "taskforge-reports",
    dependsOn: ["process-payment"],
  },
  {
    stepKey: "send-confirmation",
    name: "Send Confirmation",
    jobType: "email.send",
    queue: "taskforge-notifications",
    dependsOn: ["process-payment"],
  },
  {
    stepKey: "update-order-status",
    name: "Update Order Status",
    jobType: "notification.schedule",
    queue: "taskforge-default",
    dependsOn: ["generate-invoice", "send-confirmation"],
  },
];

const STEP_BADGE: Record<string, string> = {
  PENDING: "bg-slate-500/15 text-slate-400 border-slate-500/30",
  RUNNING: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  COMPLETED: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  FAILED: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  SKIPPED: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  CANCELLED: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
};

export function WorkflowsPanel() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("Order Processing Workflow");
  const [description, setDescription] = useState(
    "Validates order, processes payment, fans out invoice & email in parallel, then updates status",
  );
  const [steps, setSteps] = useState<DraftStep[]>(ORDER_PROCESSING_STEPS);
  const [error, setError] = useState<string | null>(null);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null);

  const workflowsQuery = useQuery({
    queryKey: ["workflows"],
    queryFn: fetchWorkflows,
    refetchInterval: 5000,
  });

  const detailQuery = useQuery({
    queryKey: ["workflow-detail", selectedWorkflowId],
    queryFn: () => fetchWorkflowDetail(selectedWorkflowId!),
    enabled: Boolean(selectedWorkflowId),
    refetchInterval: 3000,
  });

  const execQuery = useQuery({
    queryKey: ["workflow-execution", selectedExecutionId],
    queryFn: () => fetchWorkflowExecution(selectedExecutionId!),
    enabled: Boolean(selectedExecutionId),
    refetchInterval: 2000,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["workflows"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-execution"] });
  };

  const createMutation = useMutation({
    mutationFn: createWorkflow,
    onSuccess: (res) => {
      setError(null);
      setSelectedWorkflowId(res.workflow.id);
      refresh();
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Failed to create workflow");
    },
  });

  const executeMutation = useMutation({
    mutationFn: (workflowId: string) =>
      executeWorkflow(workflowId, { orderId: `ORD-${Date.now().toString().slice(-4)}` }),
    onSuccess: (res) => {
      setSelectedExecutionId(res.execution.id);
      refresh();
    },
  });

  const retryStepMutation = useMutation({
    mutationFn: ({ executionId, stepKey }: { executionId: string; stepKey: string }) =>
      retryWorkflowStep(executionId, stepKey),
    onSuccess: refresh,
  });

  const handleLoadOrderTemplate = () => {
    setName(`Order Processing ${new Date().toLocaleTimeString()}`);
    setDescription("Sequential + parallel Order Processing DAG example");
    setSteps(ORDER_PROCESSING_STEPS.map((s) => ({ ...s, dependsOn: [...s.dependsOn] })));
    setError(null);
  };

  const handleAddStep = () => {
    const idx = steps.length + 1;
    setSteps((prev) => [
      ...prev,
      {
        stepKey: `step-${idx}`,
        name: `Step ${idx}`,
        jobType: "data.process",
        queue: "taskforge-default",
        dependsOn: [],
      },
    ]);
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    createMutation.mutate({ name, description, steps });
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      <section className="rounded-lg border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <GitBranch className="h-4 w-4" /> Workflow DAG Builder
          </h2>
          <button
            type="button"
            onClick={handleLoadOrderTemplate}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-xs hover:bg-muted"
          >
            <Sparkles className="h-3 w-3" /> Order Template
          </button>
        </div>

        <form onSubmit={handleCreate} className="space-y-3 text-sm">
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Workflow Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full px-3 py-1.5 rounded-md border border-border bg-background text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-1.5 rounded-md border border-border bg-background text-sm"
            />
          </div>

          <div className="space-y-2 max-h-80 overflow-auto pr-1">
            {steps.map((step, index) => (
              <div key={index} className="p-3 rounded-md border border-border bg-background space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    value={step.stepKey}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSteps((prev) =>
                        prev.map((s, i) => (i === index ? { ...s, stepKey: val } : s)),
                      );
                    }}
                    placeholder="step-key"
                    className="w-1/2 px-2 py-1 rounded border border-border bg-card font-mono text-xs"
                  />
                  <select
                    value={step.jobType}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSteps((prev) =>
                        prev.map((s, i) => (i === index ? { ...s, jobType: val } : s)),
                      );
                    }}
                    className="px-2 py-1 rounded border border-border bg-card text-xs"
                  >
                    {[
                      "data.process",
                      "email.send",
                      "report.generate",
                      "image.process",
                      "notification.schedule",
                    ].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  {steps.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSteps((prev) => prev.filter((_, i) => i !== index))}
                      className="p-1 text-rose-400 hover:bg-muted rounded"
                      title="Remove step"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <input
                  value={step.dependsOn.join(", ")}
                  onChange={(e) => {
                    const deps = e.target.value
                      .split(",")
                      .map((d) => d.trim())
                      .filter(Boolean);
                    setSteps((prev) =>
                      prev.map((s, i) => (i === index ? { ...s, dependsOn: deps } : s)),
                    );
                  }}
                  placeholder="dependsOn (comma-separated stepKeys)"
                  className="w-full px-2 py-1 rounded border border-border bg-card text-xs"
                />
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAddStep}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-border text-xs hover:bg-muted"
            >
              <Plus className="h-3.5 w-3.5" /> Add Step
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="flex-1 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium"
            >
              {createMutation.isPending ? "Validating DAG..." : "Save Workflow"}
            </button>
          </div>
          {error && <p className="text-xs text-rose-400">{error}</p>}
        </form>
      </section>

      <section className="xl:col-span-2 space-y-4">
        <div className="rounded-lg border border-border bg-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Saved Workflows</h3>
          {workflowsQuery.isLoading ? (
            <p className="text-xs text-muted-foreground">Loading workflows...</p>
          ) : (workflowsQuery.data?.items.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              No workflows defined yet. Click <strong>Save Workflow</strong> on the left to create the
              Order Processing DAG.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {workflowsQuery.data?.items.map((wf) => (
                <div
                  key={wf.id}
                  onClick={() => setSelectedWorkflowId(wf.id)}
                  className={`py-3 flex items-center justify-between gap-3 cursor-pointer px-2 rounded ${
                    selectedWorkflowId === wf.id ? "bg-muted/60" : "hover:bg-muted/30"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium text-sm">{wf.name}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      DAG order: {wf.topologicalOrder.join(" → ")}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedWorkflowId(wf.id);
                      executeMutation.mutate(wf.id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium shrink-0"
                  >
                    <Play className="h-3.5 w-3.5" /> Execute
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {detailQuery.data && (
          <div className="rounded-lg border border-border bg-card p-5 space-y-3">
            <h3 className="text-sm font-semibold">
              Recent Executions · {detailQuery.data.workflow.name}
            </h3>
            {detailQuery.data.executions.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No executions yet. Click <strong>Execute</strong> above to launch a run.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {detailQuery.data.executions.map((ex) => (
                  <div
                    key={ex.id}
                    onClick={() => setSelectedExecutionId(ex.id)}
                    className={`p-3 rounded border cursor-pointer flex items-center justify-between ${
                      selectedExecutionId === ex.id
                        ? "border-primary bg-muted/40"
                        : "border-border hover:bg-muted/30"
                    }`}
                  >
                    <div>
                      <span className="font-mono">{ex.id}</span> ·{" "}
                      <span>{new Date(ex.createdAt).toLocaleString()}</span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full border font-medium ${STEP_BADGE[ex.status] ?? ""}`}
                    >
                      {ex.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {execQuery.data && (
          <div className="rounded-lg border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Execution Progress · {execQuery.data.execution.status}
              </h3>
              <span className="text-xs font-mono text-muted-foreground">
                {execQuery.data.execution.id}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {(execQuery.data.workflow?.steps ?? []).map((step) => {
                const st = execQuery.data.execution.stepStatuses[step.stepKey] ?? "PENDING";
                return (
                  <div
                    key={step.stepKey}
                    className="p-3 rounded border border-border bg-background flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-medium">{step.name}</div>
                      <div className="text-muted-foreground font-mono">
                        {step.stepKey} · deps: {step.dependsOn.join(", ") || "none"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full border font-medium ${STEP_BADGE[st] ?? ""}`}
                      >
                        {st}
                      </span>
                      {st === "FAILED" && (
                        <button
                          type="button"
                          onClick={() =>
                            retryStepMutation.mutate({
                              executionId: execQuery.data.execution.id,
                              stepKey: step.stepKey,
                            })
                          }
                          className="p-1 rounded border border-border hover:bg-muted"
                          title="Retry failed step"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
