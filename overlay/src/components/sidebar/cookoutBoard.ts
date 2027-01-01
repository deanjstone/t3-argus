import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect } from "react";

import { readThreadPreviewState, setActivePreviewTab } from "~/previewStateStore";
import { previewEnvironment } from "~/state/preview";
import { useAtomCommand } from "~/state/use-atom-command";
import { openUrlInPreview } from "~/browser/openFileInPreview";
import { rightPanelHostRef, startPanelOpen, useRightPanelStore } from "~/rightPanelStore";

/** Per-machine board address. Set by hand in the browser console until a settings field exists. */
export const COOKOUT_BOARD_ADDRESS_KEY = "t3argus:cookout-board-address";
/** The thread the board last opened in, so the button has a home when no thread is open. */
export const COOKOUT_LAST_THREAD_KEY = "t3argus:cookout-last-thread";

export interface CookoutThreadRef {
  readonly environmentId: string;
  readonly threadId: string;
}

export type CookoutTarget =
  | { readonly kind: "thread"; readonly threadRef: CookoutThreadRef }
  | { readonly kind: "system-browser" };

/**
 * Returns the address as a normalised `http(s)` URL, or null when the button must stay hidden.
 * Any other scheme, and any value that does not parse, counts as no address.
 */
export function resolveCookoutBoardAddress(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const parsed = parseUrlOrNull(trimmed);
  if (parsed === null) return null;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return parsed.href;
}

function parseUrlOrNull(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    // Not a URL: the caller treats this as no address, which is the documented result.
    return null;
  }
}

/** Open thread first, then the last one that was open. Never creates a thread. */
export function chooseCookoutTarget(input: {
  readonly openThread: CookoutThreadRef | null;
  readonly lastThread: CookoutThreadRef | null;
}): CookoutTarget {
  if (input.openThread !== null) return { kind: "thread", threadRef: input.openThread };
  if (input.lastThread !== null) return { kind: "thread", threadRef: input.lastThread };
  return { kind: "system-browser" };
}

export function parseStoredLastThread(raw: string | null): CookoutThreadRef | null {
  if (raw === null) return null;
  const parsed = parseJsonOrNull(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const candidate = parsed as Record<string, unknown>;
  const { environmentId, threadId } = candidate;
  if (typeof environmentId !== "string" || environmentId.length === 0) return null;
  if (typeof threadId !== "string" || threadId.length === 0) return null;
  return { environmentId, threadId };
}

function parseJsonOrNull(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    // Malformed stored value: no last thread, which the caller handles.
    return null;
  }
}

/** Browser storage read. A blocked or missing store means no address, and is logged rather than hidden. */
export function readStoredItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch (cause) {
    console.warn(`t3-argus: could not read ${key} from local storage`, cause);
    return null;
  }
}

export function writeStoredLastThread(threadRef: CookoutThreadRef): void {
  try {
    window.localStorage.setItem(COOKOUT_LAST_THREAD_KEY, JSON.stringify(threadRef));
  } catch (cause) {
    console.warn("t3-argus: could not remember the cookout thread", cause);
  }
}

/** Tabs this button opened, by thread, so a second click shows the same tab. */
const cookoutTabByThread = new Map<string, string>();

function threadKey(threadRef: CookoutThreadRef): string {
  return `${threadRef.environmentId}:${threadRef.threadId}`;
}

/** Returns the tab to show again, or null when it was closed. */
function existingCookoutTab(scopedRef: ScopedThreadRef): string | null {
  const tabId = cookoutTabByThread.get(threadKey(scopedRef));
  if (tabId === undefined) return null;
  const state = readThreadPreviewState(scopedRef);
  const stillOpen =
    state.sessions[tabId] !== undefined &&
    !state.closingTabIds.has(tabId) &&
    !state.suppressedTabIds.has(tabId);
  return stillOpen ? tabId : null;
}

/**
 * Opens the board in the built-in browser of the target thread. With no thread it
 * hands the address to the normal browser. Returns a function the rail button calls.
 */
export function useOpenCookoutBoard(
  address: string,
  openThread: CookoutThreadRef | null | undefined,
): () => void {
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const openEnvironmentId = openThread?.environmentId ?? null;
  const openThreadId = openThread?.threadId ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persist the open thread to localStorage so the button can find it later
  useEffect(() => {
    if (openEnvironmentId !== null && openThreadId !== null) {
      writeStoredLastThread({ environmentId: openEnvironmentId, threadId: openThreadId });
    }
  }, [openEnvironmentId, openThreadId]);
  return () => {
    const lastThread = parseStoredLastThread(readStoredItem(COOKOUT_LAST_THREAD_KEY));
    const openRef =
      openEnvironmentId !== null && openThreadId !== null
        ? { environmentId: openEnvironmentId, threadId: openThreadId }
        : null;
    const target = chooseCookoutTarget({ openThread: openRef, lastThread });
    if (target.kind === "system-browser") {
      window.open(address, "_blank", "noopener,noreferrer");
      return;
    }
    const threadRef = scopeThreadRef(
      EnvironmentId.make(target.threadRef.environmentId),
      ThreadId.make(target.threadRef.threadId),
    );
    const existingTab = existingCookoutTab(threadRef);
    if (existingTab !== null) {
      useRightPanelStore.getState().openBrowser(rightPanelHostRef(threadRef), existingTab);
      return;
    }
    const openPanel = startPanelOpen();
    void openUrlInPreview({ threadRef, url: address, openPreview, openPanel }).then((result) => {
      if (result._tag !== "Success") {
        console.error("t3-argus: could not open the cookout board", result.cause);
        return;
      }
      const activeTabId = readThreadPreviewState(threadRef).activeTabId;
      if (activeTabId !== null) {
        cookoutTabByThread.set(threadKey(target.threadRef), activeTabId);
        setActivePreviewTab(threadRef, activeTabId);
      }
    });
  };
}
