import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import {
  filterVisibleThreadListThreads,
  type VisibleThreadListThread,
} from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { getThreadSortTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";

export type DashboardSection = "active" | "working" | "snoozed" | "settled";

export type DashboardThread = VisibleThreadListThread &
  Parameters<typeof effectiveSnoozed>[0] &
  Parameters<typeof isThreadWorking>[0] &
  Parameters<typeof getThreadSortTimestamp>[0] & {
    readonly settledOverride: "active" | "settled" | null;
  };

export interface DashboardProject<TGroup> {
  group: TGroup;
  working: number;
  active: number;
  snoozed: number;
  settled: number;
  /** When the user last wrote in any of the project's threads, as the sidebar sorts. */
  lastActivityMs: number | null;
}

export function selectSectionFilter<T extends string>(
  current: readonly T[],
  section: T,
  additive: boolean,
): readonly T[] {
  if (!additive) return [section];
  if (!current.includes(section)) return [...current, section];
  return current.length > 1 ? current.filter((entry) => entry !== section) : current;
}

/**
 * Files each project under its first non-empty sidebar section (active, working,
 * snoozed, settled; settled also takes empty projects), using the sidebar's own
 * section rules. Sections list the most recently active projects first.
 */
export function summarizeDashboardProjects<
  TGroup extends {
    readonly memberProjects: ReadonlyArray<{
      readonly environmentId: EnvironmentId;
      readonly id: ProjectId;
    }>;
  },
>(input: {
  readonly groups: ReadonlyArray<TGroup>;
  readonly threads: ReadonlyArray<DashboardThread>;
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly capabilities: (environmentId: EnvironmentId) =>
    | {
        readonly threadSettlement?: boolean | undefined;
        readonly threadSnooze?: boolean | undefined;
      }
    | undefined;
  readonly now: string;
}): Record<DashboardSection, DashboardProject<TGroup>[]> {
  const threadsByProject = new Map<string, DashboardThread[]>();
  for (const thread of filterVisibleThreadListThreads(input.threads, {
    delegatedUnderParent: input.delegatedUnderParent,
  })) {
    const key = `${thread.environmentId}:${thread.projectId}`;
    const threads = threadsByProject.get(key);
    if (threads) threads.push(thread);
    else threadsByProject.set(key, [thread]);
  }
  const sections: Record<DashboardSection, DashboardProject<TGroup>[]> = {
    active: [],
    working: [],
    snoozed: [],
    settled: [],
  };
  for (const group of input.groups) {
    const project: DashboardProject<TGroup> = {
      group,
      working: 0,
      active: 0,
      snoozed: 0,
      settled: 0,
      lastActivityMs: null,
    };
    for (const member of group.memberProjects) {
      for (const thread of threadsByProject.get(`${member.environmentId}:${member.id}`) ?? []) {
        const capabilities = input.capabilities(thread.environmentId);
        if (capabilities?.threadSnooze === true && effectiveSnoozed(thread, { now: input.now })) {
          project.snoozed += 1;
        } else if (
          capabilities?.threadSettlement === true &&
          thread.settledOverride === "settled"
        ) {
          project.settled += 1;
        } else if (isThreadWorking(thread)) {
          project.working += 1;
        } else {
          project.active += 1;
        }
        const activityMs = getThreadSortTimestamp(thread, "updated_at");
        if (Number.isFinite(activityMs)) {
          project.lastActivityMs = Math.max(project.lastActivityMs ?? activityMs, activityMs);
        }
      }
    }
    sections[
      project.active > 0
        ? "active"
        : project.working > 0
          ? "working"
          : project.snoozed > 0
            ? "snoozed"
            : "settled"
    ].push(project);
  }
  for (const projects of Object.values(sections)) projects.sort(compareByRecency);
  return sections;
}

function compareByRecency(
  left: Pick<DashboardProject<unknown>, "lastActivityMs">,
  right: Pick<DashboardProject<unknown>, "lastActivityMs">,
): number {
  if (left.lastActivityMs === right.lastActivityMs) return 0;
  if (left.lastActivityMs === null) return 1;
  if (right.lastActivityMs === null) return -1;
  return right.lastActivityMs - left.lastActivityMs;
}
