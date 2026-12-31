import { isEditableFocused } from "../lib/editableFocus";
import { eventDocument, isElementOfAnyWindow } from "../lib/ownerWindow";
import { inside, placeCaret, updateCaret, type ConversationView } from "./conversationCaret";
import { getTimelineNavController } from "./timelineRegistry";

type Edge = "top" | "center" | "bottom";
interface ConversationModeState extends ConversationView {
  listeners: AbortController;
  pendingG: boolean;
  pendingEdge: Edge | null;
  scrollTimer: number | undefined;
}

const states = new WeakMap<Document, ConversationModeState>();

export function isConversationModeActive(doc: Document) {
  return states.has(doc);
}

export function exitConversationMode(doc: Document, options: { clearSelection?: boolean } = {}) {
  const state = states.get(doc);
  if (!state) return;
  states.delete(doc);
  state.listeners.abort();
  doc.defaultView?.clearTimeout(state.scrollTimer);
  state.area.removeAttribute("data-conversation-mode");
  state.caret.remove();
  const sel = doc.getSelection();
  if (options.clearSelection && inside(state.area, sel)) sel.removeAllRanges();
}

function setMode(state: ConversationView, mode: ConversationView["mode"]) {
  state.mode = mode;
  state.area.setAttribute("data-conversation-mode", mode);
}

// Smooth scrolling may outlive several virtualized rows, or emit no events at an edge.
function schedulePlacement(state: ConversationModeState, edge: Edge) {
  const view = state.area.ownerDocument.defaultView;
  if (!view) return;
  state.pendingEdge = edge;
  view.clearTimeout(state.scrollTimer);
  state.scrollTimer = view.setTimeout(() => {
    state.pendingEdge = null;
    if (placeCaret(state, edge)) updateCaret(state);
  }, 80);
}

export function enterConversationMode(doc: Document) {
  const view = doc.defaultView;
  const area = doc.querySelector<HTMLElement>('[data-workspace-area="conversation"]');
  if (!area || !view) return false;
  const scroller =
    area.querySelector<HTMLElement>(".messages-timeline-scroll") ??
    area.querySelector<HTMLElement>("[data-workspace-focus-default]") ??
    area;
  exitConversationMode(doc);
  const sel = doc.getSelection();
  if (inside(area, sel)) {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = sel;
    scroller.focus({ preventScroll: true });
    if (area.contains(anchorNode) && area.contains(focusNode)) {
      sel.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
    }
  } else {
    scroller.focus({ preventScroll: true });
  }
  const caret = doc.createElement("div");
  caret.setAttribute("data-custom-conversation-caret", "true");
  caret.hidden = true;
  doc.body.appendChild(caret);
  const state: ConversationModeState = {
    area,
    scroller,
    caret,
    mode: inside(area, sel) && !sel.isCollapsed ? "visual" : "normal",
    listeners: new view.AbortController(),
    pendingG: false,
    pendingEdge: null,
    scrollTimer: undefined,
  };
  states.set(doc, state);
  setMode(state, state.mode);
  if (!inside(area, sel)) placeCaret(state, "bottom");
  updateCaret(state, true);

  const { signal } = state.listeners;
  const leave = () => exitConversationMode(doc);
  const leaveIfOutside = (event: Event) => {
    if (
      isElementOfAnyWindow(event.target) &&
      (!area.contains(event.target) || isEditableFocused(event.target))
    )
      leave();
  };
  const redraw = () => updateCaret(state);
  scroller.addEventListener(
    "scroll",
    () => {
      redraw();
      if (state.pendingEdge) schedulePlacement(state, state.pendingEdge);
      else if (state.mode === "normal" && caret.hidden && doc.getSelection()?.isCollapsed) {
        schedulePlacement(state, "center");
      }
    },
    { passive: true, signal },
  );
  doc.addEventListener("selectionchange", redraw, { signal });
  view.addEventListener("resize", redraw, { signal });
  view.addEventListener("mousedown", leaveIfOutside, { capture: true, signal });
  view.addEventListener("focusin", leaveIfOutside, { capture: true, signal });
  view.addEventListener("blur", leave, { signal });
  view.addEventListener("pagehide", leave, { signal });
  return true;
}

type Direction = "forward" | "backward";
type Granularity = "character" | "word" | "line" | "lineboundary";

function modify(
  area: HTMLElement,
  sel: Selection,
  alter: "move" | "extend",
  direction: Direction,
  unit: Granularity,
) {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = sel;
  sel.modify(alter, direction, unit);
  if (inside(area, sel)) return true;
  if (anchorNode && focusNode)
    sel.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
  return false;
}

function snapLines(area: HTMLElement, sel: Selection) {
  if (!sel.rangeCount || !sel.anchorNode || !sel.focusNode) return;
  const range = sel.getRangeAt(0);
  const backwards =
    !sel.isCollapsed &&
    range.startContainer === sel.focusNode &&
    range.startOffset === sel.focusOffset;
  const { focusNode, focusOffset } = sel;
  // Crossing the anchor swaps which end of its line must stay selected.
  sel.collapse(sel.anchorNode, sel.anchorOffset);
  modify(area, sel, "move", backwards ? "forward" : "backward", "lineboundary");
  const { anchorNode, anchorOffset } = sel;
  sel.collapse(focusNode, focusOffset);
  modify(area, sel, "move", backwards ? "backward" : "forward", "lineboundary");
  if (anchorNode && sel.focusNode)
    sel.setBaseAndExtent(anchorNode, anchorOffset, sel.focusNode, sel.focusOffset);
}

function move(state: ConversationModeState, direction: Direction, unit: Granularity, count = 1) {
  const { area, mode } = state;
  const sel = area.ownerDocument.getSelection();
  if (!sel || typeof sel.modify !== "function") return;
  if (!inside(area, sel) && !placeCaret(state, "center")) return;
  for (let i = 0; i < count; i++) {
    if (!modify(area, sel, mode === "normal" ? "move" : "extend", direction, unit)) break;
  }
  if (mode === "visual-line") snapLines(area, sel);
  updateCaret(state, true);
}

function copyTarget(area: HTMLElement) {
  const sel = area.ownerDocument.getSelection();
  if (!inside(area, sel)) return null;
  const selected = !sel.isCollapsed && sel.toString();
  if (selected) return { kind: "selection", text: selected } as const;
  const node = sel.focusNode;
  const element = isElementOfAnyWindow(node) ? node : node?.parentElement;
  const message = element?.closest<HTMLElement>("[data-message-id], [data-timeline-row-id]");
  const text = message?.innerText.trim();
  return text ? ({ kind: "message", text } as const) : null;
}

async function writeClipboard(doc: Document, text: string) {
  try {
    const clipboard = doc.defaultView?.navigator.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Insecure origins and embedded browsers may only allow a native copy command.
  }
  if (!doc.execCommand) return false;
  const field = doc.createElement("textarea");
  field.className = "pointer-events-none fixed top-0 left-0 opacity-0";
  field.value = text;
  field.readOnly = true;
  const previous = doc.activeElement;
  doc.body.appendChild(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    return doc.execCommand("copy");
  } finally {
    field.remove();
    if (previous && "focus" in previous && typeof previous.focus === "function")
      previous.focus({ preventScroll: true });
  }
}

interface Callbacks {
  focusComposer: () => void;
  onCopied: (kind: "selection" | "message") => void;
  onCopyError: () => void;
}

const motions = new Map<string, [Direction, Granularity]>([
  ["h", ["backward", "character"]],
  ["ArrowLeft", ["backward", "character"]],
  ["l", ["forward", "character"]],
  ["ArrowRight", ["forward", "character"]],
  ["j", ["forward", "line"]],
  ["ArrowDown", ["forward", "line"]],
  ["k", ["backward", "line"]],
  ["ArrowUp", ["backward", "line"]],
  ["w", ["forward", "word"]],
  ["b", ["backward", "word"]],
  ["0", ["backward", "lineboundary"]],
  ["^", ["backward", "lineboundary"]],
  ["$", ["forward", "lineboundary"]],
]);

export function handleConversationModeKey(event: KeyboardEvent, callbacks: Callbacks) {
  const doc = eventDocument(event);
  const state = states.get(doc);
  if (!state || event.isComposing || event.metaKey || event.altKey) return false;
  if (!state.area.isConnected || isEditableFocused(event.target)) {
    exitConversationMode(doc);
    return false;
  }
  const { key } = event;
  if (["Shift", "Control", "Meta", "Alt"].includes(key)) return false;
  const { mode, pendingG } = state;
  state.pendingG = false;
  state.pendingEdge = null;
  doc.defaultView?.clearTimeout(state.scrollTimer);
  const sel = doc.getSelection();
  const motion = motions.get(key);
  if (event.ctrlKey) {
    const lower = key.toLowerCase();
    if (lower !== "d" && lower !== "u") return false;
    if (mode === "normal") {
      getTimelineNavController(doc)?.scrollHalfPage(lower === "d" ? 1 : -1);
      schedulePlacement(state, "center");
    } else {
      move(state, lower === "d" ? "forward" : "backward", "line", 10);
    }
  } else if (motion) {
    move(state, ...motion);
  } else if (key === "g" || key === "G") {
    if (key === "g" && !pendingG) state.pendingG = true;
    else {
      const timeline = getTimelineNavController(doc);
      if (key === "g") timeline?.scrollToTop();
      else timeline?.scrollToBottom();
      schedulePlacement(state, key === "g" ? "top" : "bottom");
    }
  } else if (key === "v" || key === "V" || (key === "Escape" && mode !== "normal")) {
    const next = key === "V" ? "visual-line" : "visual";
    if (key === "Escape" || mode === next) {
      if (inside(state.area, sel)) sel.collapse(sel.focusNode, sel.focusOffset);
      setMode(state, "normal");
    } else {
      if (!inside(state.area, sel)) placeCaret(state, "center");
      setMode(state, next);
      if (next === "visual-line" && inside(state.area, sel) && typeof sel.modify === "function")
        snapLines(state.area, sel);
    }
    updateCaret(state, true);
  } else if (key === "o" && mode !== "normal") {
    if (inside(state.area, sel)) {
      sel.setBaseAndExtent(sel.focusNode, sel.focusOffset, sel.anchorNode, sel.anchorOffset);
      updateCaret(state, true);
    }
  } else if (["Escape", "i", "q", "y", "Enter"].includes(key)) {
    const target = key === "y" || key === "Enter" ? copyTarget(state.area) : null;
    exitConversationMode(doc, { clearSelection: true });
    if (target) {
      void writeClipboard(doc, target.text).then(
        (ok) => (ok ? callbacks.onCopied(target.kind) : callbacks.onCopyError()),
        callbacks.onCopyError,
      );
    }
    callbacks.focusComposer();
  } else return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}
