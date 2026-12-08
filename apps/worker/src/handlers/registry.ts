import type { JobType } from "@taskforge/shared";

export interface JobExecutionContext {
  jobId: string;
  attempt: number;
  signal: AbortSignal;
}

export type JobHandler = (
  payload: Record<string, unknown>,
  context: JobExecutionContext,
) => Promise<Record<string, unknown>>;

/**
 * Registry mapping TaskForge job types to independent execution handlers.
 */
export class HandlerRegistry {
  private readonly handlers = new Map<JobType, JobHandler>();

  register(type: JobType, handler: JobHandler): void {
    if (this.handlers.has(type)) {
      throw new Error(`Handler already registered for job type: ${type}`);
    }
    this.handlers.set(type, handler);
  }

  get(type: JobType): JobHandler | undefined {
    return this.handlers.get(type);
  }

  listRegisteredTypes(): JobType[] {
    return Array.from(this.handlers.keys());
  }
}
