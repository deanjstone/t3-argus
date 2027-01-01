import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { getThreadSortTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ArchiveIcon,
  ClockIcon,
  HammerIcon,
  MessageCircleIcon,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { isElectron } from "../../env";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { registerCommands } from "../../shortcuts/dispatcher";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import {
  useAllEnvironmentProjectSnapshotsReady,
  useDelegatedUnderParent,
  useServerConfigs,
  useVisibleThreadShells,
} from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ProjectFavicon } from "../ProjectFavicon";
import { useSettingsProjectGroups } from "../settings/useSettingsProjectGroups";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  selectSectionFilter,
  summarizeDashboardProjects,
  type DashboardProject,
  type DashboardSection,
} from "./dashboardProjects";

const DASHBOARD_SECTIONS: ReadonlyArray<{
  readonly section: DashboardSection;
  readonly icon: LucideIcon;
}> = [
  { section: "active", icon: MessageCircleIcon },
  { section: "working", icon: HammerIcon },
  { section: "snoozed", icon: ClockIcon },
  { section: "settled", icon: ArchiveIcon },
];
const DASHBOARD_SECTION_FILTER_KEY = "t3code:dashboard:section-filter";
const DashboardSectionFilter = Schema.Array(
  Schema.Literals(["active", "working", "snoozed", "settled"]),
);
const DEFAULT_DASHBOARD_SECTION_FILTER: readonly DashboardSection[] = [
  "active",
  "working",
  "snoozed",
  "settled",
];

function useSectionLabel(section: DashboardSection): string {
  const gt = useGT();
  switch (section) {
    case "active":
      return gt`Active`;
    case "working":
      return gt`Working`;
    case "snoozed":
      return gt`Snoozed`;
    case "settled":
      return gt`Settled`;
  }
}

export function DashboardPage() {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const { handleNewThread } = useHandleNewThread();
  const groups = useSettingsProjectGroups().filter((group) => !group.isScratch);
  const threads = useVisibleThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const serverConfigs = useServerConfigs();
  const projectsReady = useAllEnvironmentProjectSnapshotsReady();
  const [sectionFilter, setSectionFilter] = useLocalStorage(
    DASHBOARD_SECTION_FILTER_KEY,
    DEFAULT_DASHBOARD_SECTION_FILTER,
    DashboardSectionFilter,
  );
  // Snooze wake times are compared against this minute, so a woken thread can
  // count as snoozed for up to a minute; the sidebar is exact.
  const nowMinute = useNowMinute();
  const sections = summarizeDashboardProjects({
    groups,
    threads,
    delegatedUnderParent,
    capabilities: (environmentId) => serverConfigs.get(environmentId)?.environment.capabilities,
    now: `${nowMinute}:00.000Z`,
  });
  const shownSections = DASHBOARD_SECTIONS.filter(
    ({ section }) => sectionFilter.includes(section) && sections[section].length > 0,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register Escape to leave the dashboard back to the last view
  useEffect(() => {
    return registerCommands(
      {},
      {
        when: () => !isCommandPaletteOpen(),
        onKeyDown: (event) => {
          if (
            event.key !== "Escape" ||
            event.defaultPrevented ||
            event.isComposing ||
            event.repeat
          ) {
            return false;
          }
          event.preventDefault();
          void navigateToMainApp();
        },
      },
    );
  }, [navigateToMainApp]);

  const openProject = (group: SidebarProjectSnapshot) => {
    const memberKeys = new Set(
      group.memberProjects.map((member) => `${member.environmentId}:${member.id}`),
    );
    const now = new Date().toISOString();
    const sectionRank = (thread: (typeof threads)[number]): number => {
      const capabilities = serverConfigs.get(thread.environmentId)?.environment.capabilities;
      if (capabilities?.threadSnooze === true && effectiveSnoozed(thread, { now })) return 2;
      if (capabilities?.threadSettlement === true && thread.settledOverride === "settled") return 3;
      if (isThreadWorking(thread)) return 1;
      return 0;
    };
    const projectThreads = filterVisibleThreadListThreads(threads, { delegatedUnderParent }).filter(
      (thread) => memberKeys.has(`${thread.environmentId}:${thread.projectId}`),
    );
    projectThreads.sort((left, right) => {
      const rankDiff = sectionRank(left) - sectionRank(right);
      if (rankDiff !== 0) return rankDiff;
      return (
        getThreadSortTimestamp(right, "updated_at") - getThreadSortTimestamp(left, "updated_at")
      );
    });
    const latestThread = projectThreads[0] ?? null;
    if (latestThread) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(latestThread.environmentId, latestThread.id)),
      });
      return;
    }
    const primaryMember = group.memberProjects[0];
    if (primaryMember) {
      void handleNewThread(scopeProjectRef(primaryMember.environmentId, primaryMember.id));
    }
  };

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none isolate">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
        {/* Keeps the window drag strip and the collapsed-sidebar toggle's room. */}
        <WorkspacePageHeader electron={isElectron} />
        <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 pb-5 pl-(--workspace-gutter-start) pr-(--workspace-gutter-end)">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            <T>Dashboard</T>
          </h1>
          {groups.length > 0 ? (
            <DashboardSectionFilterBar
              selected={sectionFilter}
              counts={sections}
              onSelect={(section, additive) =>
                setSectionFilter((current) => selectSectionFilter(current, section, additive))
              }
            />
          ) : null}
        </div>
        {groups.length === 0 ? (
          // A pending environment cannot prove the workspace is empty.
          projectsReady ? (
            <Empty className="flex-1">
              <EmptyHeader>
                <EmptyTitle>
                  <T>No projects yet</T>
                </EmptyTitle>
                <EmptyDescription>
                  <T>Add a project to see it here.</T>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : null
        ) : (
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-6 pb-12 pl-(--workspace-gutter-start) pr-(--workspace-gutter-end)">
              {shownSections.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  <T>No projects in the selected sections.</T>
                </p>
              ) : (
                shownSections.map(({ section }) => (
                  <DashboardSectionGroup
                    key={section}
                    section={section}
                    projects={sections[section]}
                    onOpenProject={openProject}
                  />
                ))
              )}
            </div>
          </ScrollArea>
        )}
      </div>
    </SidebarInset>
  );
}

function DashboardSectionGroup(props: {
  readonly section: DashboardSection;
  readonly projects: ReadonlyArray<DashboardProject<SidebarProjectSnapshot>>;
  readonly onOpenProject: (group: SidebarProjectSnapshot) => void;
}) {
  const label = useSectionLabel(props.section);
  return (
    <section aria-label={label} className="flex flex-col gap-2.5">
      <div className="flex items-baseline gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </h2>
        <span className="text-xs text-muted-foreground/70 tabular-nums">
          {props.projects.length}
        </span>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {props.projects.map((project) => (
          <li key={project.group.projectKey} className="min-w-0">
            <ProjectCard project={project} onOpen={props.onOpenProject} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// Click shows one section; Shift+click adds or removes one.
function DashboardSectionFilterBar(props: {
  readonly selected: readonly DashboardSection[];
  readonly counts: Record<DashboardSection, ReadonlyArray<unknown>>;
  readonly onSelect: (section: DashboardSection, additive: boolean) => void;
}) {
  const gt = useGT();
  return (
    <div
      role="group"
      aria-label={gt`Project sections (shift-click to show several)`}
      className="flex shrink-0 gap-0.5 rounded-lg p-0.5 panel-well"
    >
      {DASHBOARD_SECTIONS.map(({ section, icon: SectionIcon }) => (
        <DashboardSectionFilterButton
          key={section}
          section={section}
          icon={SectionIcon}
          pressed={props.selected.includes(section)}
          count={props.counts[section].length}
          onSelect={props.onSelect}
        />
      ))}
    </div>
  );
}

function DashboardSectionFilterButton(props: {
  readonly section: DashboardSection;
  readonly icon: LucideIcon;
  readonly pressed: boolean;
  readonly count: number;
  readonly onSelect: (section: DashboardSection, additive: boolean) => void;
}) {
  const label = useSectionLabel(props.section);
  const SectionIcon = props.icon;
  return (
    <button
      type="button"
      aria-pressed={props.pressed}
      onClick={(event) => props.onSelect(props.section, event.shiftKey)}
      className={cn(
        "flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium outline-none squircle transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-3.5",
        props.pressed
          ? "relative bg-(--panel-surface-active) text-foreground shadow-(--panel-drop) panel-edge"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      <SectionIcon aria-hidden />
      {label}
      <span className="text-muted-foreground tabular-nums">{props.count}</span>
    </button>
  );
}

function ProjectCard({
  project: { group, working, active, snoozed, settled, lastActivityMs },
  onOpen,
}: {
  readonly project: DashboardProject<SidebarProjectSnapshot>;
  readonly onOpen: (group: SidebarProjectSnapshot) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(group)}
      className="flex w-full cursor-pointer items-center gap-3 rounded-xl bg-(--row-surface) px-3 py-2.5 text-left outline-none squircle transition-colors hover:bg-(--row-surface-hover) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <ProjectFavicon project={group} className="size-8 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {group.displayName}
          </span>
          {lastActivityMs === null ? null : (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              <LastActivityLabel timestampMs={lastActivityMs} />
            </span>
          )}
        </span>
        <ThreadCounts working={working} active={active} snoozed={snoozed} settled={settled} />
      </span>
    </button>
  );
}

function ThreadCounts(props: {
  readonly working: number;
  readonly active: number;
  readonly snoozed: number;
  readonly settled: number;
}) {
  const gt = useGT();
  const counts = [
    { label: gt`working`, count: props.working, icon: HammerIcon, className: "text-info" },
    { label: gt`active`, count: props.active, icon: MessageCircleIcon },
    { label: gt`snoozed`, count: props.snoozed, icon: ClockIcon },
    { label: gt`settled`, count: props.settled, icon: ArchiveIcon },
  ].filter((entry) => entry.count > 0);
  const row = "flex h-4 items-center gap-2.5 text-xs text-muted-foreground tabular-nums";
  if (counts.length === 0) {
    return (
      <span className={row}>
        <T>No threads</T>
      </span>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={cn(row, "self-start")} />}>
        {counts.map(({ label, count, icon: CountIcon, className }) => (
          <span key={label} className={cn("inline-flex items-center gap-1", className)}>
            <CountIcon aria-hidden className="size-3.5" />
            {count}
            <span className="sr-only">{` ${label}`}</span>
          </span>
        ))}
      </TooltipTrigger>
      <TooltipPopup>
        {counts.map(({ label, count }) => `${count} ${label}`).join(" · ")}
      </TooltipPopup>
    </Tooltip>
  );
}

function formatCompactElapsed(elapsedMs: number): string {
  const minutes = Math.floor(elapsedMs / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

// Subscribes to the minute tick itself, so only the label re-renders each minute.
function LastActivityLabel(props: { readonly timestampMs: number }) {
  const nowMinute = useNowMinute();
  const elapsedMs = Math.max(0, Date.parse(`${nowMinute}:00.000Z`) - props.timestampMs);
  return <>{formatCompactElapsed(elapsedMs)}</>;
}

// diagnostic digest change (throwaway branch diag/real-server-14)
// diagnostic run 2 (throwaway branch diag/real-server-14)
// diagnostic run 3 (throwaway branch diag/real-server-14)
// diagnostic run 4 (throwaway branch diag/real-server-14)
// diagnostic run 5 (throwaway branch diag/real-server-14)
