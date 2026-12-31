// oxlint-disable t3code/no-untranslated-copy -- personal custom frontend UI copy intentionally stays outside upstream i18n catalogs
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { msg } from "gt-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { useSidebar } from "../components/ui/sidebar";
import { toastManager } from "../components/ui/toast";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useStableCallback } from "../hooks/useStableCallback";
import { useThreadRouteTarget } from "../hooks/useThreadRouteTarget";
import { m } from "../i18n/messages";
import { isEditableFocused } from "../lib/editableFocus";
import { isElementOfAnyWindow } from "../lib/ownerWindow";
import { isTerminalFocused } from "../lib/terminalFocus";
import { readThreadShell } from "../state/entities";
import { useThreadPopoutStore } from "../threadPopoutStore";
import { buildThreadRouteParams } from "../threadRoutes";
import { CustomKeyboardHelpModal } from "./CustomKeyboardHelpModal";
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
  type ScopeSnapshot,
} from "./keymap";
import {
  focusSidebarSearchInput,
  focusWorkspaceAreaDirect,
  handleSidebarVimKey,
  triggerActiveThreadRename,
} from "./sidebarNav";
import { findNextAttentionThread, findNextPinnedThread, stepVisibleThread } from "./sidebarThreads";
import { getTimelineNavController } from "./timelineRegistry";
import type { CustomKeyboardAction } from "./types";
import { useKeyboardTriage } from "./useKeyboardTriage";

const DIALOG_SELECTOR =
  '[role="dialog"]:not([aria-modal="false"]), [role="alertdialog"]:not([aria-modal="false"]), [aria-modal="true"], dialog[open]';

function computeScopeSnapshot(el: Element | null, doc: Document): ScopeSnapshot {
  return {
    isEditable: isEditableFocused(el),
    inComposer: Boolean(el?.closest('[data-workspace-area="composer"]')),
    inConversation:
      isConversationModeActive(doc) || Boolean(el?.closest('[data-workspace-area="conversation"]')),
  };
}

function focusComposer(doc: Document) {
  exitConversationMode(doc);
  focusWorkspaceAreaDirect("composer", { doc });
}

function KeyboardListener({
  view,
  onKeyDown,
}: {
  view: Window;
  onKeyDown: (event: KeyboardEvent, view: Window) => void;
}) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- claim bare navigation keys before the chat's type-to-focus capture listener
  useLayoutEffect(() => {
    const doc = view.document;
    const listen = (event: KeyboardEvent) => onKeyDown(event, view);
    view.addEventListener("keydown", listen, true);
    return () => {
      view.removeEventListener("keydown", listen, true);
      exitConversationMode(doc);
    };
  }, [view, onKeyDown]);
  return null;
}

export function CustomKeyboardController() {
  const router = useRouter();
  const { setOpen: setSidebarOpen } = useSidebar();
  const [helpOpen, setHelpOpen] = useState(false);

  const route = useThreadRouteTarget();
  const activeThreadRef = route?.kind === "server" ? route.threadRef : null;
  const draftId = route?.kind === "draft" ? route.draftId : null;
  const activeThreadKey = activeThreadRef ? scopedThreadKey(activeThreadRef) : null;

  const triage = useKeyboardTriage();
  const popouts = useThreadPopoutStore((state) => state.popouts);
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();

  const lastVisitedRef = useRef<{
    current: ScopedThreadRef | null;
    previous: ScopedThreadRef | null;
  }>({
    current: activeThreadRef,
    previous: null,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- retain the previous server thread across visits to drafts and settings
  useEffect(() => {
    const last = lastVisitedRef.current;
    if (activeThreadRef && (!last.current || scopedThreadKey(last.current) !== activeThreadKey)) {
      lastVisitedRef.current = { current: activeThreadRef, previous: last.current };
    }
  }, [activeThreadRef, activeThreadKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- discard only the selection owned by the outgoing conversation
  useEffect(() => {
    if (!activeThreadKey && !draftId) return;
    return () => exitConversationMode(document, { clearSelection: true });
  }, [activeThreadKey, draftId]);

  const navigateToThread = (ref: ScopedThreadRef) => {
    exitConversationMode(document, { clearSelection: true });
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(ref),
    });
  };

  const ensureSidebarOpen = () => setSidebarOpen(true);

  const runAction = (action: CustomKeyboardAction, doc: Document): boolean => {
    const threadRef = activeThreadRef;
    const threadKey = activeThreadKey;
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
        exitConversationMode(doc);
        return focusWorkspaceAreaDirect("sidebar", {
          ensureSidebarOpen,
          activeThreadKey: threadKey,
        });
      case "focus.conversation":
        return enterConversationMode(doc);
      case "focus.composer":
        focusComposer(doc);
        return true;
      case "focus.sidebarSearch":
        exitConversationMode(doc);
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
        exitConversationMode(doc);
        const threadShell = threadRef && readThreadShell(threadRef);
        const projectRef =
          threadRef && threadShell
            ? { environmentId: threadRef.environmentId, projectId: threadShell.projectId }
            : defaultProjectRef;
        if (!projectRef) {
          openCommandPalette({ open: "new-thread-in" });
          return true;
        }
        void handleNewThread(projectRef);
        return true;
      }
      case "palette.newThreadInProject":
        exitConversationMode(doc);
        openCommandPalette({ open: "new-thread-in" });
        return true;

      case "thread.rename":
        exitConversationMode(doc);
        return triggerActiveThreadRename(threadKey, ensureSidebarOpen);
      case "thread.snoozeToggle":
      case "thread.archive":
        if (!threadRef || !readThreadShell(threadRef)) return false;
        void triage(threadRef, action === "thread.archive" ? "archive" : "snooze", "active");
        return true;

      case "conversation.scrollHalfDown":
        return getTimelineNavController(doc)?.scrollHalfPage(1) ?? false;
      case "conversation.scrollHalfUp":
        return getTimelineNavController(doc)?.scrollHalfPage(-1) ?? false;
      case "conversation.nextTurn":
        return getTimelineNavController(doc)?.jumpTurn(1) ?? false;
      case "conversation.prevTurn":
        return getTimelineNavController(doc)?.jumpTurn(-1) ?? false;
    }
  };

  const [bindings] = useState(() => compileBindings(loadActiveCustomKeymap()));
  const onKeyDown = useStableCallback((event: KeyboardEvent, view: Window) => {
    if (event.isComposing || ["Shift", "Control", "Meta", "Alt"].includes(event.key)) return;
    const doc = view.document;
    const target = isElementOfAnyWindow(event.target) ? event.target : doc.activeElement;
    if (target?.closest("[data-keybinding-capture]")) return;
    const inMain = view === window;
    if (inMain && helpOpen && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setHelpOpen(false);
      return;
    }
    if (isCommandPaletteOpen(view) || (!(inMain && helpOpen) && doc.querySelector(DIALOG_SELECTOR)))
      return;

    const focus = () => focusComposer(doc);
    if (
      handleConversationModeKey(event, {
        focusComposer: focus,
        onCopied: (kind) =>
          toastManager.add({
            type: "info",
            title: kind === "selection" ? "Copied selection" : "Copied message",
          }),
        onCopyError: () =>
          toastManager.add({
            type: "error",
            title: m(msg("Failed to copy text to the clipboard.")),
          }),
      })
    )
      return;
    if (
      inMain &&
      handleSidebarVimKey(event, {
        ensureSidebarOpen,
        focusComposer: focus,
        onTriageThread: (ref, action) => void triage(ref, action, "sidebar"),
      })
    )
      return;

    const terminal = isTerminalFocused(doc);
    const scope = computeScopeSnapshot(target, doc);
    for (const { binding, chord } of bindings) {
      const { action, when } = binding;
      if (
        !inMain &&
        action !== "focus.conversation" &&
        action !== "focus.composer" &&
        !action.startsWith("conversation.")
      )
        continue;
      if (terminal && !action.startsWith("focus.")) continue;
      if (!matchesWhenScope(when, scope) || !matchesChord(event, chord, view.navigator.platform))
        continue;
      if (runAction(action, doc)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
  });

  return (
    <>
      <KeyboardListener view={window} onKeyDown={onKeyDown} />
      {popouts.map((popout) => (
        <KeyboardListener key={popout.key} view={popout.window} onKeyDown={onKeyDown} />
      ))}
      {helpOpen && <CustomKeyboardHelpModal onClose={() => setHelpOpen(false)} />}
    </>
  );
}
