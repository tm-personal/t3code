import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";

import { resolveThreadLastVisitedAt } from "../components/Sidebar.logic";
import { requestWorkspaceFocus } from "../lib/workspaceFocus";
import { isLatestRunSettled } from "../session-logic";
import { readThreadShell } from "../state/entities";
import { useUiStateStore } from "../uiStateStore";

export type SidebarSectionKey = "pinned" | "active" | "working" | "snoozed" | "settled";

const SIDEBAR_AREA_SELECTOR = '[data-workspace-area="sidebar"]';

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
  area: "sidebar" | "conversation" | "composer" | "panel" | "terminal",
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

  if (area === "sidebar") {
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

  if (area === "conversation") {
    const scroller = document.querySelector<HTMLElement>(
      '[data-workspace-area="conversation"] [data-workspace-focus-default], [data-workspace-area="conversation"]',
    );
    if (isVisibleElement(scroller)) {
      return focusElementCleanly(scroller);
    }
    requestWorkspaceFocus({ area: "conversation" });
    return true;
  }

  if (area === "panel") {
    const panel = document.querySelector<HTMLElement>('[data-workspace-area="panel"]');
    if (!isVisibleElement(panel)) return false;
    requestWorkspaceFocus({ area: "panel" });
    return true;
  }

  if (area === "terminal") {
    const terminal = document.querySelector<HTMLElement>('[data-workspace-area="terminal"]');
    if (!isVisibleElement(terminal)) return false;
    requestWorkspaceFocus({ area: "terminal" });
    return true;
  }

  return false;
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

/** Collects visible sidebar section anchor rows (first row of each section or shelf toggle). */
function collectSectionAnchors(): Array<{ section: string; element: HTMLElement }> {
  const sidebar = document.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
  if (!isVisibleElement(sidebar)) return [];

  const seen = new Set<string>();
  const anchors: Array<{ section: string; element: HTMLElement }> = [];
  const candidates = sidebar.querySelectorAll<HTMLElement>(
    "[data-sidebar-section], [data-sidebar-row^='shelf:']",
  );

  for (const el of candidates) {
    const rowAttr = el.getAttribute("data-sidebar-row");
    if (rowAttr?.startsWith("shelf:")) {
      const shelfName = rowAttr.slice("shelf:".length);
      if (!seen.has(shelfName) && isVisibleElement(el)) {
        seen.add(shelfName);
        anchors.push({ section: shelfName, element: el });
      }
      continue;
    }

    const section = el.getAttribute("data-sidebar-section");
    if (!section || seen.has(section)) continue;
    const focusTarget =
      el.querySelector<HTMLElement>("[data-sidebar-row]") ??
      (el.hasAttribute("data-sidebar-row") ? el : null);
    if (isVisibleElement(focusTarget)) {
      seen.add(section);
      anchors.push({ section, element: focusTarget });
    }
  }

  return anchors;
}

/** Jumps focus to a specific named sidebar section (pinned, active, working, snoozed, settled). */
export function focusSidebarSection(
  section: SidebarSectionKey,
  ensureSidebarOpen?: () => void,
): boolean {
  ensureSidebarOpen?.();
  requestAnimationFrame(() => {
    const anchors = collectSectionAnchors();
    const match = anchors.find((a) => a.section === section);
    if (match) {
      focusElementCleanly(match.element);
    }
  });
  return true;
}

/** Cycles focus between visible sidebar sections. */
export function stepSidebarSection(direction: 1 | -1, ensureSidebarOpen?: () => void): boolean {
  ensureSidebarOpen?.();
  requestAnimationFrame(() => {
    const anchors = collectSectionAnchors();
    if (anchors.length === 0) return;

    const active = document.activeElement as HTMLElement | null;
    const currentSection =
      active
        ?.closest<HTMLElement>("[data-sidebar-section]")
        ?.getAttribute("data-sidebar-section") ??
      active
        ?.closest<HTMLElement>("[data-sidebar-row^='shelf:']")
        ?.getAttribute("data-sidebar-row")
        ?.slice("shelf:".length) ??
      null;

    const currentIdx = currentSection ? anchors.findIndex((a) => a.section === currentSection) : -1;
    const nextIdx =
      currentIdx === -1
        ? direction === 1
          ? 0
          : anchors.length - 1
        : (currentIdx + direction + anchors.length) % anchors.length;

    const target = anchors[nextIdx];
    if (target) focusElementCleanly(target.element);
  });
  return true;
}

/** Cycles focus between visible project folders and thread groups in the sidebar. */
export function stepSidebarGroup(direction: 1 | -1, ensureSidebarOpen?: () => void): boolean {
  ensureSidebarOpen?.();
  requestAnimationFrame(() => {
    const sidebar = document.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
    if (!isVisibleElement(sidebar)) return;

    const headers = Array.from(
      sidebar.querySelectorAll<HTMLElement>(
        '[data-project-folder], [data-sidebar-row^="group:"], [data-sidebar-row^="thread-group:"]',
      ),
    ).filter(isVisibleElement);

    // Fallback: include any collapsible button row that owns children via aria-expanded
    const targets =
      headers.length > 0
        ? headers
        : Array.from(
            sidebar.querySelectorAll<HTMLElement>("[data-sidebar-row][aria-expanded]"),
          ).filter(isVisibleElement);

    if (targets.length === 0) return;

    const active = document.activeElement as HTMLElement | null;
    const currentIdx = active
      ? targets.findIndex((el) => el === active || el.contains(active))
      : -1;

    let nextIdx: number;
    if (currentIdx !== -1) {
      nextIdx = (currentIdx + direction + targets.length) % targets.length;
    } else if (active) {
      // If focused on a thread inside a group, jump relative to its position in document order.
      const idxAfter = targets.findIndex(
        (el) => (active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      );
      if (direction === 1) {
        nextIdx = idxAfter === -1 ? 0 : idxAfter;
      } else {
        nextIdx =
          idxAfter === -1 ? targets.length - 1 : (idxAfter - 1 + targets.length) % targets.length;
      }
    } else {
      nextIdx = direction === 1 ? 0 : targets.length - 1;
    }

    const target = targets[nextIdx];
    if (target) focusElementCleanly(target);
  });
  return true;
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

function threadIsWorking(ref: ScopedThreadRef): boolean {
  const shell = readThreadShell(ref);
  if (!shell || shell.archivedAt !== null) return false;
  const status = shell.runtime?.status;
  return (
    shell.remoteWorking ||
    (status === "running" && shell.blockedOnThreadWait !== true) ||
    status === "waiting" ||
    status === "preparing" ||
    status === "starting" ||
    status === "queued"
  );
}

/** Finds the next/previous thread in sidebar order matching a predicate. */
function findNextMatchingThread(
  activeThreadRef: ScopedThreadRef | null,
  predicate: (ref: ScopedThreadRef) => boolean,
  direction: 1 | -1 = 1,
): ScopedThreadRef | null {
  const visibleRefs = collectVisibleSidebarThreadRefs();
  if (visibleRefs.length === 0) return null;

  const activeKey = activeThreadRef ? scopedThreadKey(activeThreadRef) : null;
  const startIdx = activeKey
    ? visibleRefs.findIndex((ref) => scopedThreadKey(ref) === activeKey)
    : -1;

  for (let step = 1; step <= visibleRefs.length; step++) {
    const idx =
      startIdx === -1
        ? direction === 1
          ? step - 1
          : visibleRefs.length - step
        : (startIdx + direction * step + visibleRefs.length) % visibleRefs.length;
    const candidate = visibleRefs[idx];
    if (!candidate) continue;
    if (activeKey && scopedThreadKey(candidate) === activeKey) continue;
    if (predicate(candidate)) return candidate;
  }
  return null;
}

export function findNextAttentionThread(
  activeThreadRef: ScopedThreadRef | null,
  direction: 1 | -1 = 1,
): ScopedThreadRef | null {
  return findNextMatchingThread(activeThreadRef, threadNeedsAttention, direction);
}

export function findNextWorkingThread(
  activeThreadRef: ScopedThreadRef | null,
): ScopedThreadRef | null {
  return findNextMatchingThread(activeThreadRef, threadIsWorking, 1);
}
