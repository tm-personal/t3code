import { getTimelineNavController } from "./timelineRegistry";

export type ConversationMode = "normal" | "visual" | "visual-line";

type SelectionModifyDirection = "forward" | "backward";
type SelectionModifyGranularity = "character" | "word" | "line" | "lineboundary";

type ModifiableSelection = Selection & {
  modify?: (
    alter: "move" | "extend",
    direction: SelectionModifyDirection,
    granularity: SelectionModifyGranularity,
  ) => void;
};

interface ConversationModeState {
  mode: ConversationMode | null;
  pendingG: boolean;
  caretEl: HTMLDivElement | null;
  cleanupListeners: (() => void) | null;
}

const state: ConversationModeState = {
  mode: null,
  pendingG: false,
  caretEl: null,
  cleanupListeners: null,
};

function getConversationArea(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-workspace-area="conversation"]');
}

function getConversationScroller(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>(
      '[data-workspace-area="conversation"] .messages-timeline-scroll',
    ) ??
    document.querySelector<HTMLElement>(
      '[data-workspace-area="conversation"] [data-workspace-focus-default]',
    ) ??
    getConversationArea()
  );
}

function syncModeAttribute(mode: ConversationMode | null): void {
  const area = getConversationArea();
  if (!area) return;
  if (mode) {
    area.setAttribute("data-conversation-mode", mode);
  } else {
    area.removeAttribute("data-conversation-mode");
  }
}

function ensureCaretElement(): HTMLDivElement {
  if (state.caretEl && state.caretEl.isConnected) return state.caretEl;
  const el = document.createElement("div");
  el.setAttribute("data-custom-conversation-caret", "true");
  el.style.position = "fixed";
  el.style.width = "2px";
  el.style.pointerEvents = "none";
  el.style.zIndex = "45";
  el.style.borderRadius = "1px";
  el.style.background = "var(--primary, #f6c177)";
  el.style.boxShadow = "0 0 0 1px color-mix(in srgb, var(--primary, #f6c177) 35%, transparent)";
  document.body.appendChild(el);
  state.caretEl = el;
  return el;
}

function removeCaretElement(): void {
  if (state.caretEl) {
    state.caretEl.remove();
    state.caretEl = null;
  }
}

function activeCaretRect(sel: Selection): DOMRect | null {
  if (!sel.focusNode) return null;
  const range = document.createRange();
  try {
    const node = sel.focusNode;
    const offset = sel.focusOffset;
    if (node.nodeType === Node.TEXT_NODE) {
      const len = node.textContent?.length ?? 0;
      const clamped = Math.max(0, Math.min(offset, len));
      if (clamped < len) {
        range.setStart(node, clamped);
        range.setEnd(node, clamped + 1);
      } else if (len > 0) {
        range.setStart(node, len - 1);
        range.setEnd(node, len);
        const rects = range.getClientRects();
        const last = rects[rects.length - 1];
        if (last && last.height > 0) {
          return new DOMRect(last.right, last.top, 2, last.height);
        }
      }
    } else {
      range.setStart(node, Math.min(offset, node.childNodes.length));
      range.collapse(true);
    }
    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
    if (rect && rect.height > 0) return rect;
  } catch {
    return null;
  }
  return null;
}

function updateCaretVisualAndScroll(): void {
  if (!state.mode) {
    removeCaretElement();
    return;
  }
  const sel = window.getSelection();
  if (!sel || !sel.focusNode) {
    removeCaretElement();
    return;
  }

  const scroller = getConversationScroller();
  const rect = activeCaretRect(sel);
  if (!rect) {
    removeCaretElement();
    return;
  }

  if (scroller) {
    const vp = scroller.getBoundingClientRect();
    const pad = 48;
    if (rect.top < vp.top + pad) {
      scroller.scrollBy({ top: rect.top - (vp.top + pad), behavior: "auto" });
    } else if (rect.bottom > vp.bottom - pad) {
      scroller.scrollBy({ top: rect.bottom - (vp.bottom - pad), behavior: "auto" });
    }
  }

  const freshRect = activeCaretRect(sel) ?? rect;
  const caret = ensureCaretElement();
  caret.style.left = `${Math.round(freshRect.left)}px`;
  caret.style.top = `${Math.round(freshRect.top)}px`;
  caret.style.height = `${Math.max(14, Math.round(freshRect.height))}px`;
  caret.style.display = state.mode === "normal" ? "block" : "none";
}

function firstTextNodeIn(root: Node): Text | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.textContent || node.textContent.trim().length === 0) {
        return NodeFilter.FILTER_SKIP;
      }
      const parent = node.parentElement;
      if (!parent || parent.closest("button, [aria-hidden='true'], script, style")) {
        return NodeFilter.FILTER_REJECT;
      }
      const rect = parent.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  return walker.nextNode() as Text | null;
}

function placeCaretInVisibleMessage(preferEdge: "bottom" | "top" | "center" = "bottom"): boolean {
  const scroller = getConversationScroller();
  if (!scroller) return false;
  const vp = scroller.getBoundingClientRect();
  const rows = Array.from(
    scroller.querySelectorAll<HTMLElement>("[data-message-id], [data-timeline-row-id]"),
  );

  const visibleRows = rows.filter((row) => {
    const r = row.getBoundingClientRect();
    return r.height > 0 && r.bottom > vp.top + 8 && r.top < vp.bottom - 8;
  });

  if (visibleRows.length === 0) return false;

  const targetRow =
    preferEdge === "top"
      ? visibleRows[0]
      : preferEdge === "center"
        ? visibleRows[Math.floor(visibleRows.length / 2)]
        : visibleRows[visibleRows.length - 1];

  if (!targetRow) return false;

  const textContainer =
    targetRow.querySelector<HTMLElement>("[data-thread-find-text]") ?? targetRow;
  const textNode = firstTextNodeIn(textContainer) ?? firstTextNodeIn(targetRow);
  if (!textNode) return false;

  const leadingWs = textNode.textContent?.match(/^\s*/)?.[0].length ?? 0;
  const sel = window.getSelection();
  if (!sel) return false;
  sel.removeAllRanges();
  const range = document.createRange();
  range.setStart(textNode, Math.min(leadingWs, textNode.length));
  range.collapse(true);
  sel.addRange(range);
  updateCaretVisualAndScroll();
  return true;
}

function isSelectionInsideConversation(sel: Selection | null): boolean {
  if (!sel || !sel.focusNode) return false;
  const area = getConversationArea();
  return area !== null && area.contains(sel.focusNode);
}

export function isConversationModeActive(): boolean {
  return state.mode !== null;
}

export function exitConversationMode(options: { clearSelection?: boolean } = {}): void {
  state.mode = null;
  state.pendingG = false;
  state.cleanupListeners?.();
  state.cleanupListeners = null;
  syncModeAttribute(null);
  removeCaretElement();
  if (options.clearSelection) {
    window.getSelection()?.removeAllRanges();
  }
}

export function enterConversationMode(): boolean {
  const area = getConversationArea();
  const scroller = getConversationScroller();
  if (!area || !scroller) return false;

  // Preserve an existing selection inside the conversation (e.g. from Cmd+F find), otherwise anchor in latest visible message.
  const sel = window.getSelection();
  const hadSelectionInside = isSelectionInsideConversation(sel);

  state.mode = hadSelectionInside && sel && !sel.isCollapsed ? "visual" : "normal";
  state.pendingG = false;
  syncModeAttribute(state.mode);
  scroller.focus({ preventScroll: true });

  if (!hadSelectionInside) {
    placeCaretInVisibleMessage("bottom");
  } else {
    updateCaretVisualAndScroll();
  }

  state.cleanupListeners?.();
  const onScroll = () => updateCaretVisualAndScroll();
  const onPointerDown = (ev: MouseEvent) => {
    const target = ev.target as Node | null;
    if (target && !area.contains(target)) {
      exitConversationMode();
    }
  };
  scroller.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("mousedown", onPointerDown, true);
  state.cleanupListeners = () => {
    scroller.removeEventListener("scroll", onScroll);
    window.removeEventListener("mousedown", onPointerDown, true);
  };

  return true;
}

function modifySelection(
  alter: "move" | "extend",
  direction: SelectionModifyDirection,
  granularity: SelectionModifyGranularity,
  count = 1,
): void {
  const sel = window.getSelection() as ModifiableSelection | null;
  if (!sel || typeof sel.modify !== "function") return;
  if (!isSelectionInsideConversation(sel)) {
    placeCaretInVisibleMessage("center");
  }
  const area = getConversationArea();
  for (let i = 0; i < count; i++) {
    const prevNode = sel.focusNode;
    const prevOffset = sel.focusOffset;
    sel.modify(alter, direction, granularity);
    // Keep caret clamped inside the conversation container.
    if (area && sel.focusNode && !area.contains(sel.focusNode) && prevNode) {
      try {
        if (alter === "move") {
          sel.collapse(prevNode, prevOffset);
        } else if (sel.anchorNode) {
          sel.setBaseAndExtent(sel.anchorNode, sel.anchorOffset, prevNode, prevOffset);
        }
      } catch {
        // ignore invalid range clamp
      }
      break;
    }
  }
  updateCaretVisualAndScroll();
}

function snapVisualLineSelection(): void {
  const sel = window.getSelection() as ModifiableSelection | null;
  if (!sel || typeof sel.modify !== "function") return;
  if (!isSelectionInsideConversation(sel)) {
    placeCaretInVisibleMessage("center");
  }
  sel.modify("move", "backward", "lineboundary");
  sel.modify("extend", "forward", "lineboundary");
  updateCaretVisualAndScroll();
}

function copyCurrentSelectionOrMessage(): { kind: "selection" | "message"; text: string } | null {
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) {
    const text = sel.toString();
    if (text.length > 0) {
      void navigator.clipboard.writeText(text);
      return { kind: "selection", text };
    }
  }
  const focusEl =
    sel?.focusNode instanceof HTMLElement ? sel.focusNode : sel?.focusNode?.parentElement;
  const msgEl = focusEl?.closest<HTMLElement>("[data-message-id], [data-timeline-row-id]");
  const text = msgEl?.innerText?.trim() ?? "";
  if (!text) return null;
  void navigator.clipboard.writeText(text);
  return { kind: "message", text };
}

export function handleConversationModeKey(
  event: KeyboardEvent,
  callbacks: {
    focusComposer: () => void;
    onCopied: (kind: "selection" | "message") => void;
  },
): boolean {
  if (!state.mode) return false;

  // Let Cmd / Alt / Hyper chords pass through to global shortcuts (thread switching, Cmd+C, Cmd+F, etc.).
  if (event.metaKey || event.altKey) return false;

  const key = event.key;
  if (key === "Shift" || key === "Control" || key === "Meta" || key === "Alt") {
    return false;
  }

  // Ctrl+d / Ctrl+u half-page scroll inside conversation mode
  if (event.ctrlKey) {
    const lower = key.toLowerCase();
    if (lower === "d" || lower === "u") {
      event.preventDefault();
      event.stopPropagation();
      const dir: SelectionModifyDirection = lower === "d" ? "forward" : "backward";
      if (state.mode === "normal") {
        getTimelineNavController()?.scrollHalfPage(lower === "d" ? 1 : -1);
        requestAnimationFrame(() => placeCaretInVisibleMessage("center"));
      } else {
        modifySelection("extend", dir, "line", 10);
      }
      return true;
    }
    return false;
  }

  // Handle second key of `g g`
  if (state.pendingG) {
    state.pendingG = false;
    if (key === "g") {
      event.preventDefault();
      event.stopPropagation();
      getTimelineNavController()?.scrollToTop();
      requestAnimationFrame(() => placeCaretInVisibleMessage("top"));
      return true;
    }
  }

  if (key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    if (state.mode === "visual" || state.mode === "visual-line") {
      const sel = window.getSelection();
      if (sel?.focusNode) {
        try {
          sel.collapse(sel.focusNode, sel.focusOffset);
        } catch {
          sel.removeAllRanges();
        }
      }
      state.mode = "normal";
      syncModeAttribute("normal");
      updateCaretVisualAndScroll();
      return true;
    }
    exitConversationMode({ clearSelection: true });
    callbacks.focusComposer();
    return true;
  }

  if (key === "i" || key === "q") {
    event.preventDefault();
    event.stopPropagation();
    exitConversationMode({ clearSelection: true });
    callbacks.focusComposer();
    return true;
  }

  if (key === "v") {
    event.preventDefault();
    event.stopPropagation();
    if (state.mode === "visual") {
      const sel = window.getSelection();
      if (sel?.focusNode) sel.collapse(sel.focusNode, sel.focusOffset);
      state.mode = "normal";
    } else {
      state.mode = "visual";
    }
    syncModeAttribute(state.mode);
    updateCaretVisualAndScroll();
    return true;
  }

  if (key === "V") {
    event.preventDefault();
    event.stopPropagation();
    if (state.mode === "visual-line") {
      const sel = window.getSelection();
      if (sel?.focusNode) sel.collapse(sel.focusNode, sel.focusOffset);
      state.mode = "normal";
    } else {
      state.mode = "visual-line";
      snapVisualLineSelection();
    }
    syncModeAttribute(state.mode);
    updateCaretVisualAndScroll();
    return true;
  }

  if (key === "o" && (state.mode === "visual" || state.mode === "visual-line")) {
    event.preventDefault();
    event.stopPropagation();
    const sel = window.getSelection();
    if (sel?.anchorNode && sel.focusNode) {
      sel.setBaseAndExtent(sel.focusNode, sel.focusOffset, sel.anchorNode, sel.anchorOffset);
      updateCaretVisualAndScroll();
    }
    return true;
  }

  if (key === "y" || key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    const copied = copyCurrentSelectionOrMessage();
    if (copied) callbacks.onCopied(copied.kind);
    exitConversationMode({ clearSelection: true });
    callbacks.focusComposer();
    return true;
  }

  const alter: "move" | "extend" = state.mode === "normal" ? "move" : "extend";

  switch (key) {
    case "h":
    case "ArrowLeft":
      event.preventDefault();
      event.stopPropagation();
      modifySelection(alter, "backward", "character");
      return true;
    case "l":
    case "ArrowRight":
      event.preventDefault();
      event.stopPropagation();
      modifySelection(alter, "forward", "character");
      return true;
    case "j":
    case "ArrowDown":
      event.preventDefault();
      event.stopPropagation();
      modifySelection(alter, "forward", "line");
      if (state.mode === "visual-line") {
        modifySelection("extend", "forward", "lineboundary");
      }
      return true;
    case "k":
    case "ArrowUp":
      event.preventDefault();
      event.stopPropagation();
      modifySelection(alter, "backward", "line");
      if (state.mode === "visual-line") {
        modifySelection("extend", "backward", "lineboundary");
      }
      return true;
    case "w":
      event.preventDefault();
      event.stopPropagation();
      modifySelection(alter, "forward", "word");
      return true;
    case "b":
      event.preventDefault();
      event.stopPropagation();
      modifySelection(alter, "backward", "word");
      return true;
    case "0":
    case "^":
      event.preventDefault();
      event.stopPropagation();
      modifySelection(alter, "backward", "lineboundary");
      return true;
    case "$":
      event.preventDefault();
      event.stopPropagation();
      modifySelection(alter, "forward", "lineboundary");
      return true;
    case "g":
      event.preventDefault();
      event.stopPropagation();
      state.pendingG = true;
      return true;
    case "G":
      event.preventDefault();
      event.stopPropagation();
      getTimelineNavController()?.scrollToBottom();
      requestAnimationFrame(() => placeCaretInVisibleMessage("bottom"));
      return true;
    default:
      return false;
  }
}
