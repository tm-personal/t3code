import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";

import { resolveThreadLastVisitedAt } from "../components/Sidebar.logic";
import { requestWorkspaceFocus } from "../lib/workspaceFocus";
import { isLatestRunSettled } from "../session-logic";
import { readThreadShell } from "../state/entities";
import { useUiStateStore } from "../uiStateStore";

export type SidebarRowTriageAction = "settle" | "pin" | "snooze" | "archive";

const SIDEBAR_AREA_SELECTOR = '[data-workspace-area="sidebar"]';

let sidebarPendingG = false;

function isVisibleElement(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if (el.closest('[hidden], [inert], [aria-hidden="true"], [data-state="collapsed"]')) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function focusElementCleanly(el: HTMLElement): boolean {
  el.scrollIntoView({ block: "nearest" });
  el.focus({ preventScroll: true });
  return document.activeElement === el || el.contains(document.activeElement);
}

/** Focuses a specific workspace area directly, optionally ensuring the sidebar is open. */
export function focusWorkspaceAreaDirect(
  area: "sidebar" | "composer",
  options: {
    ensureSidebarOpen?: () => void;
    activeThreadKey?: string | null;
  } = {},
): boolean {
  if (area === "composer") {
    const editable = document.querySelector<HTMLElement>(
      '[data-workspace-area="composer"] [contenteditable="true"]',
    );
    if (isVisibleElement(editable)) {
      return focusElementCleanly(editable);
    }
    requestWorkspaceFocus({ area: "composer" });
    return true;
  }

  options.ensureSidebarOpen?.();
  const tryFocusSidebar = () => {
    const sidebar = document.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
    if (!isVisibleElement(sidebar)) {
      requestWorkspaceFocus({ area: "sidebar" });
      return;
    }
    if (options.activeThreadKey) {
      const activeRow = sidebar.querySelector<HTMLElement>(
        `[data-sidebar-row="${CSS.escape(options.activeThreadKey)}"]`,
      );
      if (isVisibleElement(activeRow)) {
        focusElementCleanly(activeRow);
        return;
      }
    }
    const firstRow = sidebar.querySelector<HTMLElement>("[data-sidebar-row]");
    if (isVisibleElement(firstRow)) {
      focusElementCleanly(firstRow);
      return;
    }
    requestWorkspaceFocus({ area: "sidebar" });
  };
  requestAnimationFrame(tryFocusSidebar);
  return true;
}

/** Opens the sidebar if collapsed and focuses the sidebar's thread filter input. */
export function focusSidebarSearchInput(ensureSidebarOpen?: () => void): boolean {
  ensureSidebarOpen?.();
  requestAnimationFrame(() => {
    const sidebar = document.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
    if (!sidebar) return;
    const input = sidebar.querySelector<HTMLInputElement>(
      'input[type="search"], input[role="combobox"], input[placeholder*="Filter"], input[placeholder*="Search"]',
    );
    if (isVisibleElement(input)) {
      input.focus();
      input.select();
    }
  });
  return true;
}

function focusedSidebarThreadRef(active: HTMLElement): ScopedThreadRef | null {
  const item = active.closest<HTMLElement>("[data-thread-item]");
  const key = item?.getAttribute("data-thread-item");
  return key ? parseScopedThreadKey(key) : null;
}

/** Handles bare Vim navigation and direct row triage inside the focused Threads sidebar. */
export function handleSidebarVimKey(
  event: KeyboardEvent,
  callbacks: {
    ensureSidebarOpen: () => void;
    focusComposer: () => void;
    onTriageThread: (ref: ScopedThreadRef, action: SidebarRowTriageAction) => void;
  },
): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active || active.closest(SIDEBAR_AREA_SELECTOR) === null) return false;
  if (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable) {
    return false;
  }

  const key = event.key;
  if (sidebarPendingG) {
    sidebarPendingG = false;
    if (key === "g") {
      event.preventDefault();
      event.stopPropagation();
      const sidebar = document.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
      const firstRow = sidebar
        ? Array.from(sidebar.querySelectorAll<HTMLElement>("[data-sidebar-row]")).find(
            isVisibleElement,
          )
        : null;
      if (firstRow) focusElementCleanly(firstRow);
      return true;
    }
  }

  const dispatchArrow = (arrowKey: "ArrowDown" | "ArrowUp" | "ArrowLeft" | "ArrowRight") => {
    event.preventDefault();
    event.stopPropagation();
    active.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: arrowKey,
        code: arrowKey,
        bubbles: true,
        cancelable: true,
      }),
    );
    return true;
  };

  switch (key) {
    case "j":
      return dispatchArrow("ArrowDown");
    case "k":
      return dispatchArrow("ArrowUp");
    case "h":
      return dispatchArrow("ArrowLeft");
    case "l":
      return dispatchArrow("ArrowRight");
    case "g":
      event.preventDefault();
      event.stopPropagation();
      sidebarPendingG = true;
      return true;
    case "G": {
      event.preventDefault();
      event.stopPropagation();
      const sidebar = document.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
      const rows = sidebar
        ? Array.from(sidebar.querySelectorAll<HTMLElement>("[data-sidebar-row]")).filter(
            isVisibleElement,
          )
        : [];
      const lastRow = rows[rows.length - 1];
      if (lastRow) focusElementCleanly(lastRow);
      return true;
    }
    case "/":
      event.preventDefault();
      event.stopPropagation();
      focusSidebarSearchInput(callbacks.ensureSidebarOpen);
      return true;
    case "r": {
      const row = active.closest<HTMLElement>("[data-sidebar-row]");
      if (!row) return false;
      event.preventDefault();
      event.stopPropagation();
      row.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "F2",
          code: "F2",
          bubbles: true,
          cancelable: true,
        }),
      );
      return true;
    }
    case "m": {
      const row = active.closest<HTMLElement>("[data-sidebar-row]");
      if (!row) return false;
      event.preventDefault();
      event.stopPropagation();
      const rect = row.getBoundingClientRect();
      row.dispatchEvent(
        new PointerEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + Math.min(rect.width / 2, 120),
          clientY: rect.top + rect.height / 2,
          button: -1,
        }),
      );
      return true;
    }
    case "s":
    case "p":
    case "z":
    case "x": {
      const threadRef = focusedSidebarThreadRef(active);
      if (!threadRef) return false;
      event.preventDefault();
      event.stopPropagation();
      const actionMap: Record<"s" | "p" | "z" | "x", SidebarRowTriageAction> = {
        s: "settle",
        p: "pin",
        z: "snooze",
        x: "archive",
      };
      callbacks.onTriageThread(threadRef, actionMap[key]);
      return true;
    }
    case "Escape":
      event.preventDefault();
      event.stopPropagation();
      callbacks.focusComposer();
      return true;
    default:
      return false;
  }
}

/** Triggers inline rename (F2) on the active thread's sidebar row. */
export function triggerActiveThreadRename(
  activeThreadKey: string | null,
  ensureSidebarOpen?: () => void,
): boolean {
  if (!activeThreadKey) return false;
  ensureSidebarOpen?.();
  requestAnimationFrame(() => {
    const row = document.querySelector<HTMLElement>(
      `${SIDEBAR_AREA_SELECTOR} [data-sidebar-row="${CSS.escape(activeThreadKey)}"]`,
    );
    if (!isVisibleElement(row)) return;
    focusElementCleanly(row);
    row.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "F2",
        code: "F2",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  return true;
}

/** Collects visible sidebar thread refs in exact visual order. */
function collectVisibleSidebarThreadRefs(): Array<ScopedThreadRef> {
  const sidebar = document.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
  if (!sidebar) return [];
  const items = sidebar.querySelectorAll<HTMLElement>("[data-thread-item]");
  const refs: Array<ScopedThreadRef> = [];
  const seen = new Set<string>();
  for (const item of items) {
    const key = item.getAttribute("data-thread-item");
    if (!key || seen.has(key)) continue;
    const parsed = parseScopedThreadKey(key);
    if (!parsed) continue;
    seen.add(key);
    refs.push(parsed);
  }
  return refs;
}

function threadNeedsAttention(ref: ScopedThreadRef): boolean {
  const shell = readThreadShell(ref);
  if (!shell || shell.archivedAt !== null) return false;

  if (
    shell.hasPendingApprovals ||
    shell.hasPendingUserInput ||
    shell.pendingSubagentRequest === "approval" ||
    shell.pendingSubagentRequest === "user_input" ||
    (shell.pendingGuestMessageCount ?? 0) > 0
  ) {
    return true;
  }

  const localLastVisitedAtById = useUiStateStore.getState().threadLastVisitedAtById;
  const localLastVisitedAt =
    localLastVisitedAtById[scopedThreadKey(ref)] ?? localLastVisitedAtById[ref.threadId];
  const lastVisitedAt = resolveThreadLastVisitedAt(shell.lastVisitedAt, localLastVisitedAt);
  const threadForUnread = { ...shell, lastVisitedAt: lastVisitedAt ?? null };

  if (hasUnseenRunFailure(threadForUnread)) return true;

  const hasPlanReady =
    !shell.hasPendingUserInput &&
    shell.interactionMode === "plan" &&
    isLatestRunSettled(shell.latestRun, shell.runtime) &&
    shell.hasActionableProposedPlan;
  if (hasPlanReady) return true;

  return hasUnseenCompletion(threadForUnread);
}

function findNextMatchingThread(
  activeThreadRef: ScopedThreadRef | null,
  predicate: (ref: ScopedThreadRef) => boolean,
  direction: 1 | -1 = 1,
): ScopedThreadRef | null {
  const refs = collectVisibleSidebarThreadRefs();
  if (refs.length === 0) return null;

  const activeKey = activeThreadRef ? scopedThreadKey(activeThreadRef) : null;
  const startIdx = activeKey ? refs.findIndex((r) => scopedThreadKey(r) === activeKey) : -1;

  for (let step = 1; step <= refs.length; step++) {
    const idx =
      startIdx === -1
        ? direction === 1
          ? step - 1
          : refs.length - step
        : (startIdx + direction * step + refs.length * 2) % refs.length;
    const candidate = refs[idx];
    if (!candidate) continue;
    if (activeKey && scopedThreadKey(candidate) === activeKey) continue;
    if (predicate(candidate)) return candidate;
  }
  return null;
}

export function stepVisibleThread(
  activeThreadRef: ScopedThreadRef | null,
  direction: 1 | -1 = 1,
): ScopedThreadRef | null {
  return findNextMatchingThread(activeThreadRef, () => true, direction);
}

export function findNextAttentionThread(
  activeThreadRef: ScopedThreadRef | null,
  direction: 1 | -1 = 1,
): ScopedThreadRef | null {
  return findNextMatchingThread(activeThreadRef, threadNeedsAttention, direction);
}

function threadIsPinned(ref: ScopedThreadRef): boolean {
  const shell = readThreadShell(ref);
  return shell !== null && shell.archivedAt === null && shell.pinnedAt !== null;
}

export function findNextPinnedThread(
  activeThreadRef: ScopedThreadRef | null,
  direction: 1 | -1 = 1,
): ScopedThreadRef | null {
  return findNextMatchingThread(activeThreadRef, threadIsPinned, direction);
}
