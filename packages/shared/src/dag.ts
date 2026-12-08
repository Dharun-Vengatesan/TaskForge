export interface DagStepNode {
  stepKey: string;
  dependsOn: string[];
}

export interface DagValidationResult {
  valid: true;
  topologicalOrder: string[];
}

/**
 * Validate a workflow step graph as a Directed Acyclic Graph (DAG).
 * Rejects empty graphs, duplicate step keys, self-dependencies, unknown dependencies, and cycles.
 */
export function validateWorkflowDag(steps: DagStepNode[]): DagValidationResult {
  if (steps.length === 0) {
    throw new Error("Workflow must contain at least one step");
  }

  const stepMap = new Map<string, DagStepNode>();
  for (const step of steps) {
    const key = step.stepKey.trim();
    if (!key) {
      throw new Error("Workflow stepKey cannot be empty");
    }
    if (stepMap.has(key)) {
      throw new Error(`Duplicate workflow stepKey: "${key}"`);
    }
    stepMap.set(key, { stepKey: key, dependsOn: step.dependsOn });
  }

  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const key of stepMap.keys()) {
    inDegree.set(key, 0);
    adjacency.set(key, []);
  }

  for (const step of stepMap.values()) {
    const seenDeps = new Set<string>();
    for (const rawDep of step.dependsOn) {
      const dep = rawDep.trim();
      if (dep === step.stepKey) {
        throw new Error(`Workflow step "${step.stepKey}" cannot depend on itself`);
      }
      if (!stepMap.has(dep)) {
        throw new Error(
          `Workflow step "${step.stepKey}" depends on unknown step "${dep}"`,
        );
      }
      if (!seenDeps.has(dep)) {
        seenDeps.add(dep);
        adjacency.get(dep)!.push(step.stepKey);
        inDegree.set(step.stepKey, (inDegree.get(step.stepKey) ?? 0) + 1);
      }
    }
  }

  // Kahn's algorithm for cycle detection and topological ordering
  const queue: string[] = [];
  for (const [key, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(key);
    }
  }

  const topologicalOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    topologicalOrder.push(current);

    for (const downstream of adjacency.get(current) ?? []) {
      const nextDeg = (inDegree.get(downstream) ?? 0) - 1;
      inDegree.set(downstream, nextDeg);
      if (nextDeg === 0) {
        queue.push(downstream);
      }
    }
  }

  if (topologicalOrder.length !== stepMap.size) {
    const cycleNodes = Array.from(inDegree.entries())
      .filter(([, deg]) => deg > 0)
      .map(([key]) => key);
    throw new Error(`Workflow DAG contains a cycle involving: ${cycleNodes.join(", ")}`);
  }

  return { valid: true, topologicalOrder };
}

/**
 * Returns steps currently in PENDING status whose upstream dependencies are all COMPLETED.
 */
export function getReadyWorkflowSteps<T extends DagStepNode>(
  steps: T[],
  stepStatuses: Record<string, string>,
): T[] {
  return steps.filter((step) => {
    if ((stepStatuses[step.stepKey] ?? "PENDING") !== "PENDING") {
      return false;
    }
    return step.dependsOn.every((dep) => stepStatuses[dep] === "COMPLETED");
  });
}

/**
 * Returns true if any upstream dependency of `step` has permanently failed, been skipped, or cancelled.
 */
export function hasFailedUpstreamDependency(
  step: DagStepNode,
  stepStatuses: Record<string, string>,
): boolean {
  return step.dependsOn.some((dep) => {
    const st = stepStatuses[dep];
    return st === "FAILED" || st === "SKIPPED" || st === "CANCELLED";
  });
}
