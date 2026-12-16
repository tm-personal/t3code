// oxlint-disable t3code/no-untranslated-copy -- personal custom frontend UI copy intentionally stays outside upstream i18n catalogs
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useMatches, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { useSidebar } from "../components/ui/sidebar";
import { toastManager } from "../components/ui/toast";
import { useStableCallback } from "../hooks/useStableCallback";
import { useThreadActionMenu } from "../hooks/useThreadActionMenu";
import { isTerminalFocused } from "../lib/terminalFocus";
import { readProject, readThreadShell } from "../state/entities";
import { buildThreadRouteParams, resolveThreadRouteRef } from "../threadRoutes";
import { toggleComposerVimEnabled } from "./composerVimExtension";
import {
  compileBindings,
  loadActiveCustomKeymap,
  matchesChord,
  matchesWhenScope,
  type CompiledBinding,
  type ScopeSnapshot,
} from "./keymap";
import {
  findNextAttentionThread,
  findNextWorkingThread,
  focusSidebarSearchInput,
  focusSidebarSection,
  focusWorkspaceAreaDirect,
  stepSidebarGroup,
  stepSidebarSection,
  triggerActiveThreadRename,
} from "./sidebarNav";
import { getTimelineNavController } from "./timelineRegistry";
import type { CustomKeyboardAction } from "./types";

const SEQUENCE_TIMEOUT_MS = 700;
const DIALOG_SELECTOR =
  '[role="dialog"]:not([aria-modal="false"]), [role="alertdialog"]:not([aria-modal="false"]), [aria-modal="true"], dialog[open]';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.closest('[contenteditable="true"]') !== null;
}

function isKeybindingCapture(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("[data-keybinding-capture]") !== null;
}

function isModalDialogOpen(helpOpen: boolean): boolean {
  if (helpOpen) return false; // help overlay handles its own Esc / toggle
  return document.querySelector(DIALOG_SELECTOR) !== null;
}

function computeScopeSnapshot(target: EventTarget | null): ScopeSnapshot {
  const el =
    target instanceof HTMLElement ? target : (document.activeElement as HTMLElement | null);
  const editable = isEditableElement(el);
  const inComposer = el?.closest('[data-workspace-area="composer"]') !== null;
  const inConversation = el?.closest('[data-workspace-area="conversation"]') !== null;
  const inSidebar = el?.closest('[data-workspace-area="sidebar"]') !== null;
  return {
    isEditable: editable,
    inComposer,
    inConversation,
    inSidebar,
  };
}

export function CustomKeyboardController() {
  const router = useRouter();
  const { setOpen: setSidebarOpen } = useSidebar();
  const [helpOpen, setHelpOpen] = useState(false);

  // Track active route thread & previous visited thread for `thread.recentSwitch`.
  const activeParams = useMatches({
    select: (matches) => matches.at(-1)?.params ?? {},
  });
  const activeThreadRef = resolveThreadRouteRef(activeParams);
  const activeThreadKey = activeThreadRef ? scopedThreadKey(activeThreadRef) : null;

  const activeThreadShell = activeThreadRef ? readThreadShell(activeThreadRef) : null;
  const activeProject =
    activeThreadRef && activeThreadShell
      ? readProject({
          environmentId: activeThreadRef.environmentId,
          projectId: activeThreadShell.projectId,
        })
      : null;

  const { readMenu } = useThreadActionMenu({
    threadRef: activeThreadRef,
    projectCwd: activeProject?.workspaceRoot ?? null,
    canShareWithGuest: false,
  });

  const lastVisitedRef = useRef<{
    current: ScopedThreadRef | null;
    previous: ScopedThreadRef | null;
  }>({
    current: activeThreadRef,
    previous: null,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks the previously active route thread outside React state for toggle-back navigation
  useEffect(() => {
    const prevCurrent = lastVisitedRef.current.current;
    const prevKey = prevCurrent ? scopedThreadKey(prevCurrent) : null;
    if (activeThreadRef && activeThreadKey !== prevKey) {
      if (prevCurrent) {
        lastVisitedRef.current.previous = prevCurrent;
      }
      lastVisitedRef.current.current = activeThreadRef;
    }
  }, [activeThreadRef, activeThreadKey]);

  const readLatestState = useStableCallback(() => ({
    activeThreadRef,
    activeThreadKey,
    readMenu,
    router,
    setSidebarOpen,
    helpOpen,
  }));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches the global capture-phase keydown listener and sequence timer while mounted
  useEffect(() => {
    const activeBindings = loadActiveCustomKeymap();
    const compiled: ReadonlyArray<CompiledBinding> = compileBindings(activeBindings);

    let pendingFirst: CompiledBinding[] = [];
    let sequenceTimer: number | null = null;

    const clearSequence = () => {
      pendingFirst = [];
      if (sequenceTimer !== null) {
        window.clearTimeout(sequenceTimer);
        sequenceTimer = null;
      }
    };

    const navigateToThread = (ref: ScopedThreadRef) => {
      void readLatestState().router.navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(ref),
      });
    };

    const runAction = (action: CustomKeyboardAction): boolean => {
      const {
        activeThreadRef: threadRef,
        activeThreadKey: threadKey,
        readMenu: readThreadMenu,
        setSidebarOpen: openSidebarFn,
      } = readLatestState();
      const ensureSidebarOpen = () => openSidebarFn(true);

      switch (action) {
        case "customKeyboard.toggleHelp":
          setHelpOpen((prev) => !prev);
          return true;

        case "composer.vim.toggle": {
          const enabled = toggleComposerVimEnabled();
          toastManager.add({
            type: "info",
            title: enabled ? "Composer Vim mode enabled" : "Composer Vim mode disabled",
          });
          return true;
        }

        case "focus.sidebar":
          return focusWorkspaceAreaDirect("sidebar", {
            ensureSidebarOpen,
            activeThreadKey: threadKey,
          });
        case "focus.composer":
          return focusWorkspaceAreaDirect("composer");
        case "focus.conversation":
          return focusWorkspaceAreaDirect("conversation");
        case "focus.rightPanel":
          return focusWorkspaceAreaDirect("panel");
        case "focus.terminal":
          return focusWorkspaceAreaDirect("terminal");
        case "focus.sidebarSearch":
          return focusSidebarSearchInput(ensureSidebarOpen);

        case "thread.nextAttention":
        case "thread.prevAttention": {
          const dir = action === "thread.nextAttention" ? 1 : -1;
          const target = findNextAttentionThread(threadRef, dir);
          if (!target) {
            toastManager.add({ type: "info", title: "No other threads need attention" });
            return true;
          }
          navigateToThread(target);
          return true;
        }
        case "thread.nextWorking": {
          const target = findNextWorkingThread(threadRef);
          if (!target) {
            toastManager.add({ type: "info", title: "No other working threads" });
            return true;
          }
          navigateToThread(target);
          return true;
        }
        case "thread.recentSwitch": {
          const prev = lastVisitedRef.current.previous;
          if (!prev) return false;
          navigateToThread(prev);
          return true;
        }
        case "sidebar.nextSection":
          return stepSidebarSection(1, ensureSidebarOpen);
        case "sidebar.prevSection":
          return stepSidebarSection(-1, ensureSidebarOpen);
        case "sidebar.nextGroup":
          return stepSidebarGroup(1, ensureSidebarOpen);
        case "sidebar.prevGroup":
          return stepSidebarGroup(-1, ensureSidebarOpen);
        case "sidebar.section.pinned":
          return focusSidebarSection("pinned", ensureSidebarOpen);
        case "sidebar.section.active":
          return focusSidebarSection("active", ensureSidebarOpen);
        case "sidebar.section.working":
          return focusSidebarSection("working", ensureSidebarOpen);
        case "sidebar.section.snoozed":
          return focusSidebarSection("snoozed", ensureSidebarOpen);
        case "sidebar.section.settled":
          return focusSidebarSection("settled", ensureSidebarOpen);

        case "palette.newThreadInProject":
          openCommandPalette({ open: "new-thread-in" });
          return true;

        case "thread.rename":
          return triggerActiveThreadRename(threadKey, ensureSidebarOpen);
        case "thread.snooze":
        case "thread.snoozeQuick":
        case "thread.unsnooze":
        case "thread.archive":
        case "thread.fork":
        case "thread.moveProject":
        case "thread.group":
        case "thread.ungroup":
        case "thread.markUnread": {
          const menu = readThreadMenu();
          if (!menu) return false;
          const map: Record<string, string> = {
            "thread.snooze": "snooze:custom",
            "thread.snoozeQuick": "snooze:preset:0",
            "thread.unsnooze": "unsnooze",
            "thread.archive": "archive",
            "thread.fork": "new-thread-on-branch",
            "thread.moveProject": "move-workspace",
            "thread.group": "group",
            "thread.ungroup": "ungroup",
            "thread.markUnread": "mark-unread",
          };
          const menuId = map[action];
          if (!menuId) return false;
          void menu.run(menuId as never);
          return true;
        }

        case "conversation.scrollHalfDown":
          return getTimelineNavController()?.scrollHalfPage(1) ?? false;
        case "conversation.scrollHalfUp":
          return getTimelineNavController()?.scrollHalfPage(-1) ?? false;
        case "conversation.scrollLineDown":
          return getTimelineNavController()?.scrollBy(84) ?? false;
        case "conversation.scrollLineUp":
          return getTimelineNavController()?.scrollBy(-84) ?? false;
        case "conversation.scrollTop":
          return getTimelineNavController()?.scrollToTop() ?? false;
        case "conversation.scrollBottom":
          return getTimelineNavController()?.scrollToBottom() ?? false;
        case "conversation.nextTurn":
          return getTimelineNavController()?.jumpTurn(1) ?? false;
        case "conversation.prevTurn":
          return getTimelineNavController()?.jumpTurn(-1) ?? false;

        default:
          return false;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (isKeybindingCapture(event.target)) return;

      const { helpOpen: isHelpOpen } = readLatestState();

      // Close help overlay on Escape
      if (isHelpOpen && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setHelpOpen(false);
        return;
      }

      if (isCommandPaletteOpen() || isModalDialogOpen(isHelpOpen)) {
        clearSequence();
        return;
      }

      // Let terminals own their keys unless a direct focus-escape shortcut (alt+1..5) is pressed.
      const terminalHasFocus = isTerminalFocused();
      const scope = computeScopeSnapshot(event.target);

      // Ignore bare modifier keys so sequences aren't cancelled by pressing Shift/Alt.
      if (
        event.key === "Shift" ||
        event.key === "Control" ||
        event.key === "Meta" ||
        event.key === "Alt"
      ) {
        return;
      }

      // 1. Check pending 2-key sequence completion first.
      if (pendingFirst.length > 0) {
        const candidates = pendingFirst;
        clearSequence();
        for (const candidate of candidates) {
          if (
            candidate.sequence.length === 2 &&
            matchesWhenScope(candidate.binding.when, scope) &&
            matchesChord(event, candidate.sequence[1]!, navigator.platform)
          ) {
            if (runAction(candidate.binding.action)) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
          }
        }
        // If second key didn't match, fall through to check as fresh chord.
      }

      // 2. Check if this key starts a 2-key sequence (only when not inside terminal).
      if (!terminalHasFocus) {
        const seqStarters = compiled.filter(
          (entry) =>
            entry.sequence.length === 2 &&
            matchesWhenScope(entry.binding.when, scope) &&
            matchesChord(event, entry.sequence[0]!, navigator.platform),
        );
        if (seqStarters.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          pendingFirst = seqStarters;
          sequenceTimer = window.setTimeout(clearSequence, SEQUENCE_TIMEOUT_MS);
          return;
        }
      }

      // 3. Check single-stroke bindings.
      for (const entry of compiled) {
        if (entry.sequence.length !== 1) continue;
        if (terminalHasFocus && !entry.binding.action.startsWith("focus.")) continue;
        if (!matchesWhenScope(entry.binding.when, scope)) continue;
        if (!matchesChord(event, entry.sequence[0]!, navigator.platform)) continue;

        if (runAction(entry.binding.action)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      clearSequence();
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [readLatestState]);

  if (!helpOpen) return null;

  const keymap = loadActiveCustomKeymap();
  const categories = Array.from(new Set(keymap.map((b) => b.category)));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-xs"
      onClick={() => setHelpOpen(false)}
    >
      <div
        className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 className="text-sm font-semibold">Custom Keyboard Shortcuts</h2>
            <p className="text-xs text-muted-foreground">
              Press Esc to close · Edit apps/web/src/customKeyboard/keymap.ts to customize
            </p>
          </div>
          <button
            type="button"
            className="rounded-md border border-border px-2 py-1 text-xs hover:bg-accent"
            onClick={() => setHelpOpen(false)}
          >
            Close
          </button>
        </div>

        <div className="space-y-4">
          {categories.map((category) => (
            <div key={category}>
              <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {category}
              </h3>
              <div className="divide-y divide-border/50 rounded-lg border border-border/60">
                {keymap
                  .filter((b) => b.category === category)
                  .map((b) => (
                    <div
                      key={`${b.action}:${b.keys}`}
                      className="flex items-center justify-between gap-4 px-3 py-1.5 text-xs"
                    >
                      <span className="text-foreground">{b.description}</span>
                      <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                        {b.keys}
                      </kbd>
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
