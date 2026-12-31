// oxlint-disable t3code/no-untranslated-copy -- personal custom frontend UI copy intentionally stays outside upstream i18n catalogs
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useMatches, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { requestCustomSnooze } from "../components/customSnoozeDialogStore";
import { useSidebar } from "../components/ui/sidebar";
import { toastManager } from "../components/ui/toast";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useStableCallback } from "../hooks/useStableCallback";
import { useThreadActionMenu } from "../hooks/useThreadActionMenu";
import { useThreadActions } from "../hooks/useThreadActions";
import { isTerminalFocused } from "../lib/terminalFocus";
import { readProject, readThreadShell } from "../state/entities";
import { buildThreadRouteParams, resolveThreadRouteRef } from "../threadRoutes";
import { toggleComposerVimEnabled } from "./composerVimExtension";
import {
  enterConversationMode,
  exitConversationMode,
  handleConversationModeKey,
  isConversationModeActive,
} from "./conversationCopyMode";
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
  findNextPinnedThread,
  focusSidebarSearchInput,
  focusWorkspaceAreaDirect,
  handleSidebarVimKey,
  stepVisibleThread,
  triggerActiveThreadRename,
  type SidebarRowTriageAction,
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
  if (helpOpen) return false;
  return document.querySelector(DIALOG_SELECTOR) !== null;
}

function computeScopeSnapshot(target: EventTarget | null): ScopeSnapshot {
  const el =
    target instanceof HTMLElement ? target : (document.activeElement as HTMLElement | null);
  const editable = isEditableElement(el);
  const inComposer = el?.closest('[data-workspace-area="composer"]') !== null;
  const inConversation =
    isConversationModeActive() || el?.closest('[data-workspace-area="conversation"]') !== null;
  return {
    isEditable: editable,
    inComposer,
    inConversation,
  };
}

export function CustomKeyboardController() {
  const router = useRouter();
  const { setOpen: setSidebarOpen } = useSidebar();
  const [helpOpen, setHelpOpen] = useState(false);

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

  const {
    settleThread,
    unsettleThread,
    pinThread,
    confirmAndUnpinThread,
    snoozeThread,
    unsnoozeThread,
    archiveThread,
  } = useThreadActions();

  const { defaultProjectRef, handleNewThread } = useHandleNewThread();

  const lastVisitedRef = useRef<{
    current: ScopedThreadRef | null;
    previous: ScopedThreadRef | null;
  }>({
    current: activeThreadRef,
    previous: null,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks the previously active route thread outside React state for toggle-back navigation and exits conversation copy mode on thread switch
  useEffect(() => {
    const prevCurrent = lastVisitedRef.current.current;
    const prevKey = prevCurrent ? scopedThreadKey(prevCurrent) : null;
    if (activeThreadRef && activeThreadKey !== prevKey) {
      exitConversationMode({ clearSelection: true });
      if (prevCurrent) {
        lastVisitedRef.current.previous = prevCurrent;
      }
      lastVisitedRef.current.current = activeThreadRef;
    }
  }, [activeThreadRef, activeThreadKey]);

  const triageFocusedSidebarThread = useStableCallback(
    (targetRef: ScopedThreadRef, action: SidebarRowTriageAction) => {
      const shell = readThreadShell(targetRef);
      if (!shell) return;
      switch (action) {
        case "settle":
          void (shell.settledAt !== null ? unsettleThread(targetRef) : settleThread(targetRef));
          return;
        case "pin":
          void (shell.pinnedAt !== null ? confirmAndUnpinThread(targetRef) : pinThread(targetRef));
          return;
        case "snooze":
          if (effectiveSnoozed(shell, { now: new Date().toISOString() })) {
            void unsnoozeThread(targetRef);
          } else {
            void requestCustomSnooze().then((choice) => {
              if (choice) void snoozeThread(targetRef, choice.snoozedUntil);
            });
          }
          return;
        case "archive":
          void archiveThread(targetRef);
          return;
      }
    },
  );

  const readLatestState = useStableCallback(() => ({
    activeThreadRef,
    activeThreadKey,
    activeThreadShell,
    defaultProjectRef,
    handleNewThread,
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
      exitConversationMode({ clearSelection: true });
      void readLatestState().router.navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(ref),
      });
    };

    const focusComposer = () => {
      exitConversationMode();
      focusWorkspaceAreaDirect("composer");
    };

    const runAction = (action: CustomKeyboardAction): boolean => {
      const {
        activeThreadRef: threadRef,
        activeThreadKey: threadKey,
        activeThreadShell: threadShell,
        defaultProjectRef: fallbackProjectRef,
        handleNewThread: openNewThread,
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
          exitConversationMode();
          return focusWorkspaceAreaDirect("sidebar", {
            ensureSidebarOpen,
            activeThreadKey: threadKey,
          });
        case "focus.conversation":
          return enterConversationMode();
        case "focus.composer":
          focusComposer();
          return true;
        case "focus.sidebarSearch":
          exitConversationMode();
          return focusSidebarSearchInput(ensureSidebarOpen);

        case "thread.next":
        case "thread.prev": {
          const dir = action === "thread.next" ? 1 : -1;
          const target = stepVisibleThread(threadRef, dir);
          if (!target) return false;
          navigateToThread(target);
          return true;
        }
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
        case "thread.nextPinned":
        case "thread.prevPinned": {
          const dir = action === "thread.nextPinned" ? 1 : -1;
          const target = findNextPinnedThread(threadRef, dir);
          if (!target) {
            toastManager.add({ type: "info", title: "No other pinned threads" });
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
        case "thread.new": {
          exitConversationMode();
          const projectRef =
            threadRef && threadShell
              ? { environmentId: threadRef.environmentId, projectId: threadShell.projectId }
              : fallbackProjectRef;
          if (!projectRef) {
            openCommandPalette({ open: "new-thread-in" });
            return true;
          }
          void openNewThread(projectRef);
          return true;
        }
        case "palette.newThreadInProject":
          exitConversationMode();
          openCommandPalette({ open: "new-thread-in" });
          return true;

        case "thread.rename":
          exitConversationMode();
          return triggerActiveThreadRename(threadKey, ensureSidebarOpen);
        case "thread.snoozeToggle": {
          const menu = readThreadMenu();
          if (!menu) return false;
          const canUnsnooze = menu.items.some((item) => item.id === "unsnooze" && !item.disabled);
          void menu.run((canUnsnooze ? "unsnooze" : "snooze:custom") as never);
          return true;
        }
        case "thread.archive": {
          const menu = readThreadMenu();
          if (!menu) return false;
          void menu.run("archive" as never);
          return true;
        }

        case "conversation.scrollHalfDown":
          return getTimelineNavController()?.scrollHalfPage(1) ?? false;
        case "conversation.scrollHalfUp":
          return getTimelineNavController()?.scrollHalfPage(-1) ?? false;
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

      const { helpOpen: isHelpOpen, setSidebarOpen: openSidebarFn } = readLatestState();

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

      if (
        event.key === "Shift" ||
        event.key === "Control" ||
        event.key === "Meta" ||
        event.key === "Alt"
      ) {
        return;
      }

      // Unified Conversation reading / visual-select / copy mode handles its own bare keys first.
      if (isConversationModeActive()) {
        const handled = handleConversationModeKey(event, {
          focusComposer,
          onCopied: (kind) => {
            toastManager.add({
              type: "info",
              title: kind === "selection" ? "Copied selection" : "Copied message",
            });
          },
        });
        if (handled) return;
      }

      // Bare Vim navigation & focused-row triage inside the Threads sidebar.
      if (
        handleSidebarVimKey(event, {
          ensureSidebarOpen: () => openSidebarFn(true),
          focusComposer,
          onTriageThread: triageFocusedSidebarThread,
        })
      ) {
        return;
      }

      const terminalHasFocus = isTerminalFocused();
      const scope = computeScopeSnapshot(event.target);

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
      }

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
      exitConversationMode();
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [readLatestState, triageFocusedSidebarThread]);

  if (!helpOpen) return null;

  const keymap = loadActiveCustomKeymap();
  const categories = Array.from(new Set(keymap.map((b) => b.category)));

  // Group duplicate shortcuts pointing to the same action on a single cheat-sheet row.
  const groupedByCategory = categories.map((category) => {
    const byAction = new Map<CustomKeyboardAction, { description: string; keys: Array<string> }>();
    for (const b of keymap) {
      if (b.category !== category) continue;
      const existing = byAction.get(b.action);
      if (existing) {
        existing.keys.push(b.keys);
      } else {
        byAction.set(b.action, { description: b.description, keys: [b.keys] });
      }
    }
    return { category, rows: Array.from(byAction.entries()) };
  });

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
          {groupedByCategory.map(({ category, rows }) => (
            <div key={category}>
              <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {category}
              </h3>
              <div className="divide-y divide-border/50 rounded-lg border border-border/60">
                {rows.map(([action, row]) => (
                  <div
                    key={action}
                    className="flex items-center justify-between gap-4 px-3 py-1.5 text-xs"
                  >
                    <span className="text-foreground">{row.description}</span>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      {row.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div>
            <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Inside Focused Modes (Bare Keys)
            </h3>
            <div className="divide-y divide-border/50 rounded-lg border border-border/60 text-xs">
              <div className="flex items-center justify-between gap-4 px-3 py-1.5">
                <span className="text-foreground">
                  Conversation: caret nav, visual select, copy, exit to composer
                </span>
                <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                  hjkl / wb / 0$ / gg G / v V / y / Esc i
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-4 px-3 py-1.5">
                <span className="text-foreground">
                  Sidebar nav: move, collapse/expand, top/bottom, search, exit
                </span>
                <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                  j k / h l / gg G / / / Esc
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-4 px-3 py-1.5">
                <span className="text-foreground">
                  Sidebar row triage: rename, settle, pin, snooze, archive, menu
                </span>
                <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                  r / s / p / z / x / m
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-4 px-3 py-1.5">
                <span className="text-foreground">
                  Composer Vim: redo, cut-to-yank, move lines, select all
                </span>
                <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                  U / Space+d / J K / Ctrl+a
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
