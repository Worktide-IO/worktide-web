/** One ticket's computed priority signal (materialized on the task server-side). */
export type PriorityScoreEntry = {
  score: number;
  blocked: boolean;
  parts: { label: string; contribution: number }[];
};

/** The stored priority-score fields on a task row. */
type ScoredTask = {
  priorityScore?: number | null;
  priorityScoreBlocked?: boolean;
  priorityScoreParts?: { label: string; contribution: number }[] | null;
};

/**
 * Build a score entry from the task's stored fields. Returns undefined when the
 * task has not been scored yet (worktide:priority:recompute hasn't run for it).
 */
export function scoreEntryFromTask(task: ScoredTask | undefined | null): PriorityScoreEntry | undefined {
  if (!task || task.priorityScore == null) return undefined;
  return {
    score: task.priorityScore,
    blocked: task.priorityScoreBlocked ?? false,
    parts: task.priorityScoreParts ?? [],
  };
}
