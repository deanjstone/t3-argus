import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import {
  ChartNoAxesColumnIcon,
  GiftIcon,
  GlobeIcon,
  LayoutGridIcon,
  MessageSquareIcon,
  SettingsIcon,
  WorkflowIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { memo, useEffect } from "react";

import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { cn } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { useWrappedUnopened } from "../../state/wrappedNotice";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import {
  COOKOUT_BOARD_ADDRESS_KEY,
  readStoredItem,
  resolveCookoutBoardAddress,
  useOpenCookoutBoard,
} from "./cookoutBoard";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { isAppModalPage, isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";

const APP_NAV_VARIANT_KEY = "t3code:redesign:app-nav";
const AppNavVariant = Schema.Literals(["rail", "seamless", "menu"]);
export type AppNavVariant = typeof AppNavVariant.Type;
const isAppNavVariant = Schema.is(AppNavVariant);

export const APP_RAIL_WIDTH_REM: Record<AppNavVariant, number> = {
  rail: 3.5,
  seamless: 3,
  menu: 0,
};

/**
 * `?nav=seamless` (the default: a rail on the canvas color, without separation),
 * `?nav=rail` or `?nav=menu` picks the variant, which then sticks across navigation.
 */
export function useAppNavVariant(): AppNavVariant {
  const [storedVariant, setStoredVariant] = useLocalStorage(
    APP_NAV_VARIANT_KEY,
    "seamless",
    AppNavVariant,
  );
  const requested = useLocation({
    select: (location) => new URLSearchParams(location.searchStr).get("nav"),
  });
  const requestedVariant = isAppNavVariant(requested) ? requested : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persist explicit ?nav= query override to localStorage
  useEffect(() => {
    if (requestedVariant) setStoredVariant(requestedVariant);
  }, [requestedVariant, setStoredVariant]);
  return requestedVariant ?? storedVariant;
}

interface AppNavItem {
  key: string;
  icon: ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
}

function useAppNavItems(): { primary: AppNavItem[]; secondary: AppNavItem[] } {
  const gt = useGT();
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const pathname = useLocation({ select: (location) => location.pathname });
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const isWrappedUnopened = useWrappedUnopened();
  const cookoutAddress = resolveCookoutBoardAddress(readStoredItem(COOKOUT_BOARD_ADDRESS_KEY));
  const openThreadRef = useThreadRouteRef();
  const openCookoutBoard = useOpenCookoutBoard(cookoutAddress ?? "", openThreadRef);

  const primary: AppNavItem[] = [
    {
      key: "threads",
      icon: <MessageSquareIcon />,
      label: gt`Threads`,
      active: !isSidebarUtilityPage(pathname) && !isAppModalPage(pathname),
      onClick: () => void navigateToMainApp(),
    },
    {
      key: "dashboard",
      icon: <LayoutGridIcon />,
      label: gt`Dashboard`,
      active: pathname === "/dashboard" || pathname === "/dashboard/",
      onClick: () => void navigate({ to: "/dashboard" }),
    },
  ];
  if (issuesSupported && !hiddenEntries.includes("issues")) {
    primary.push({
      key: "issues",
      icon: <IssueGlyph.issue />,
      label: gt({ context: "sidebar link to the list of issues" })`Issues`,
      active: pathname === "/issues" || pathname === "/issues/",
      onClick: () => void navigate({ to: "/issues", search: readIssueListPreferences() }),
    });
  }
  if (pullRequestsSupported && !hiddenEntries.includes("pullRequests")) {
    primary.push({
      key: "pull-requests",
      icon: <PullRequestGlyph.pullRequest />,
      label: gt`Pull requests`,
      active: pathname === "/pull-requests" || pathname === "/pull-requests/",
      onClick: () =>
        void navigate({ to: "/pull-requests", search: readPullRequestListPreferences() }),
    });
  }
  primary.push({
    key: "workflows",
    icon: <WorkflowIcon />,
    label: gt`Workflows`,
    active: pathname === "/workflows" || pathname === "/workflows/",
    onClick: () => void navigate({ to: "/workflows" }),
  });

  const secondary: AppNavItem[] = [];
  if (cookoutAddress !== null) {
    secondary.push({
      key: "cookout",
      icon: <GlobeIcon />,
      label: gt`Cookout`,
      onClick: openCookoutBoard,
    });
  }
  if (!hiddenEntries.includes("usage")) {
    secondary.push({
      key: "usage",
      icon: <ChartNoAxesColumnIcon />,
      label: gt`Usage`,
      active: pathname === "/usage" || pathname === "/usage/",
      onClick: () => void navigate({ to: "/usage" }),
    });
  }
  secondary.push(
    {
      key: "wrapped",
      icon: (
        <>
          <GiftIcon />
          {isWrappedUnopened ? (
            <span
              aria-hidden
              className="absolute right-1.5 top-1.5 size-2 rounded-full bg-primary ring-2 ring-background"
            />
          ) : null}
        </>
      ),
      label: gt`Wrapped 2026`,
      active: pathname === "/wrapped" || pathname === "/wrapped/",
      onClick: () => void navigate({ to: "/wrapped" }),
    },
    {
      key: "settings",
      icon: (
        <>
          <SettingsIcon />
          {hasMcpFailures ? (
            <span
              aria-hidden
              className="absolute right-1.5 top-1.5 size-2 rounded-full bg-warning ring-2 ring-background"
            />
          ) : null}
        </>
      ),
      label: gt`Settings`,
      active: pathname === "/settings" || pathname.startsWith("/settings/"),
      onClick: () => void navigate({ to: "/settings" }),
    },
  );
  return { primary, secondary };
}

function AppRailItem({ item }: { item: AppNavItem }) {
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={item.label}
          aria-current={item.active ? "page" : undefined}
          onClick={item.onClick}
          className={cn(
            "relative flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none squircle transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-[18px]",
            item.active
              ? "bg-(--panel-surface) text-foreground panel-edge"
              : "hover:bg-(--panel-surface) hover:text-foreground",
          )}
        />
      }
      label={item.label}
      side="right"
    >
      {item.icon}
    </SharedTooltipTrigger>
  );
}

/**
 * Slim app-level navigation left of the thread sidebar. Desktop only; the
 * mobile sheet keeps these destinations in its footer.
 */
export const AppRail = memo(function AppRail({ seamless }: { seamless: boolean }) {
  const gt = useGT();
  const { primary, secondary } = useAppNavItems();

  return (
    <nav
      aria-label={gt`App`}
      className={cn(
        "relative z-20 hidden w-(--app-rail-width) shrink-0 flex-col gap-1 pt-(--workspace-topbar-height) pb-5 md:flex",
        seamless ? "items-end bg-background" : "items-center",
        !seamless &&
          "bg-(--rail-surface) shadow-(--rail-shadow) after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:w-px after:bg-(image:--rail-edge)",
      )}
    >
      {primary.map((item) => (
        <AppRailItem key={item.key} item={item} />
      ))}
      <div className="mt-auto flex flex-col items-center gap-2">
        {secondary.map((item) => (
          <AppRailItem key={item.key} item={item} />
        ))}
      </div>
    </nav>
  );
});

function SidebarNavMenuItem({ item }: { item: AppNavItem }) {
  return (
    <button
      type="button"
      aria-current={item.active ? "page" : undefined}
      onClick={item.onClick}
      className={cn(
        "relative flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-none squircle transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
        item.active
          ? "bg-(--panel-surface) text-foreground panel-edge"
          : "text-muted-foreground hover:bg-(--panel-surface) hover:text-foreground",
      )}
    >
      {item.icon}
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
    </button>
  );
}

/** The app navigation as a menu under the sidebar brand (the "menu" variant). */
export const SidebarNavMenu = memo(function SidebarNavMenu() {
  const gt = useGT();
  const { primary, secondary } = useAppNavItems();

  return (
    <nav aria-label={gt`App`} className="mx-3 mt-1 mb-3 hidden shrink-0 flex-col gap-0.5 md:flex">
      {primary.map((item) => (
        <SidebarNavMenuItem key={item.key} item={item} />
      ))}
      <div className="mx-2.5 my-1.5 h-px bg-(--panel-edge)" />
      {secondary.map((item) => (
        <SidebarNavMenuItem key={item.key} item={item} />
      ))}
    </nav>
  );
});
