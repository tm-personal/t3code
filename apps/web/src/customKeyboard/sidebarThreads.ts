import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";

import { resolveThreadLastVisitedAt } from "../components/Sidebar.logic";
import { isLatestRunSettled } from "../session-logic";
import { readThreadShell } from "../state/entities";
import { useUiStateStore } from "../uiStateStore";

const SIDEBAR_AREA_SELECTOR = '[data-workspace-area="sidebar"]';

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
