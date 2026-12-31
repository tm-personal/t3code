import { Extension } from "@tiptap/core";
import { closeHistory, redo, undo } from "@tiptap/pm/history";
import { Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export type ComposerVimMode = "insert" | "normal" | "visual" | "visual-line";

const VIM_ENABLED_STORAGE_KEY = "t3code_composer_vim_enabled_v1";
const VIM_PLUGIN_KEY = new PluginKey("t3CustomComposerVim");

const enabledListeners = new Set<(enabled: boolean) => void>();

let inMemoryVimEnabled: boolean | null = null;

function isComposerVimEnabled(): boolean {
  if (inMemoryVimEnabled !== null) return inMemoryVimEnabled;
  try {
    const raw = window.localStorage.getItem(VIM_ENABLED_STORAGE_KEY);
    if (raw === "false") return false;
    return true;
  } catch {
    return true;
  }
}

function setComposerVimEnabled(enabled: boolean): void {
  inMemoryVimEnabled = enabled;
  try {
    window.localStorage.setItem(VIM_ENABLED_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage quota errors
  }
  for (const listener of enabledListeners) {
    listener(enabled);
  }
}

export function toggleComposerVimEnabled(): boolean {
  const next = !isComposerVimEnabled();
  setComposerVimEnabled(next);
  return next;
}

interface VimRuntime {
  mode: ComposerVimMode;
  operator: "d" | "c" | "y" | null;
  pendingPrefix: "g" | "i" | "a" | "leader" | null;
  yankOnDelete: boolean;
  countBuffer: string;
  visualAnchor: number;
  yankText: string;
  yankLinewise: boolean;
}

function createInitialRuntime(): VimRuntime {
  return {
    mode: "insert",
    operator: null,
    pendingPrefix: null,
    yankOnDelete: false,
    countBuffer: "",
    visualAnchor: 0,
    yankText: "",
    yankLinewise: false,
  };
}

function syncModeAttribute(view: EditorView, mode: ComposerVimMode): void {
  if (!isComposerVimEnabled()) {
    view.dom.removeAttribute("data-vim-mode");
    return;
  }
  view.dom.setAttribute("data-vim-mode", mode);
}

function resetPending(rt: VimRuntime): void {
  rt.operator = null;
  rt.pendingPrefix = null;
  rt.yankOnDelete = false;
  rt.countBuffer = "";
}

function consumeCount(rt: VimRuntime): number {
  const n = rt.countBuffer ? Math.min(99, Math.max(1, Number.parseInt(rt.countBuffer, 10))) : 1;
  rt.countBuffer = "";
  return Number.isFinite(n) ? n : 1;
}

function getBlockBounds(
  doc: ProseMirrorNode,
  pos: number,
): { start: number; end: number; depth: number } {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  for (let d = $pos.depth; d > 0; d--) {
    if ($pos.node(d).isTextblock) {
      return { start: $pos.start(d), end: $pos.end(d), depth: d };
    }
  }
  return { start: 0, end: doc.content.size, depth: 0 };
}

function isWordChar(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

/** Reads flat character + inline-atom tokens inside a single textblock along with doc positions. */
interface BlockToken {
  readonly pos: number;
  readonly end: number;
  readonly ch: string; // single char or "\uFFFC" for inline atom chip
}

function scanTextblock(doc: ProseMirrorNode, start: number, end: number): Array<BlockToken> {
  const tokens: Array<BlockToken> = [];
  doc.nodesBetween(start, end, (node, nodePos) => {
    if (node.isText && node.text) {
      for (let i = 0; i < node.text.length; i++) {
        const p = nodePos + i;
        if (p >= start && p < end) {
          tokens.push({ pos: p, end: p + 1, ch: node.text[i]! });
        }
      }
      return false;
    }
    if (node.isInline && node.isAtom) {
      if (nodePos >= start && nodePos < end) {
        tokens.push({ pos: nodePos, end: nodePos + node.nodeSize, ch: "\uFFFC" });
      }
      return false;
    }
    return true;
  });
  return tokens;
}

function charClass(ch: string): 0 | 1 | 2 {
  if (isWhitespace(ch)) return 0;
  if (ch === "\uFFFC" || isWordChar(ch)) return 1;
  return 2;
}

function moveWordForward(doc: ProseMirrorNode, pos: number, count: number): number {
  let cur = pos;
  for (let step = 0; step < count; step++) {
    const { start, end } = getBlockBounds(doc, cur);
    const tokens = scanTextblock(doc, start, end);
    const idx = tokens.findIndex((t) => t.pos >= cur);
    if (idx === -1 || idx >= tokens.length - 1) {
      // Hop to next textblock if one exists
      const next = nextTextblockStart(doc, end);
      if (next !== null) {
        cur = next;
        continue;
      }
      return end;
    }
    let i = idx;
    const startCls = charClass(tokens[i]!.ch);
    while (i < tokens.length && charClass(tokens[i]!.ch) === startCls) i++;
    while (i < tokens.length && charClass(tokens[i]!.ch) === 0) i++;
    if (i < tokens.length) {
      cur = tokens[i]!.pos;
    } else {
      const next = nextTextblockStart(doc, end);
      cur = next ?? end;
    }
  }
  return cur;
}

function moveWordEnd(doc: ProseMirrorNode, pos: number, count: number): number {
  let cur = pos;
  for (let step = 0; step < count; step++) {
    const { start, end } = getBlockBounds(doc, cur);
    const tokens = scanTextblock(doc, start, end);
    let i = tokens.findIndex((t) => t.pos >= cur);
    if (i === -1) {
      const next = nextTextblockStart(doc, end);
      if (next === null) return end;
      cur = next;
      continue;
    }
    if (i < tokens.length - 1) i++;
    while (i < tokens.length && charClass(tokens[i]!.ch) === 0) i++;
    if (i >= tokens.length) {
      const next = nextTextblockStart(doc, end);
      if (next === null) return end;
      cur = next;
      continue;
    }
    const cls = charClass(tokens[i]!.ch);
    while (i + 1 < tokens.length && charClass(tokens[i + 1]!.ch) === cls) i++;
    cur = tokens[i]!.end;
  }
  return cur;
}

function moveWordBackward(doc: ProseMirrorNode, pos: number, count: number): number {
  let cur = pos;
  for (let step = 0; step < count; step++) {
    const { start, end } = getBlockBounds(doc, cur);
    const tokens = scanTextblock(doc, start, end);
    let i = -1;
    for (let k = tokens.length - 1; k >= 0; k--) {
      if (tokens[k]!.pos < cur) {
        i = k;
        break;
      }
    }
    if (i === -1) {
      const prev = prevTextblockEnd(doc, start);
      if (prev !== null) {
        cur = prev;
        continue;
      }
      return start;
    }
    while (i > 0 && charClass(tokens[i]!.ch) === 0) i--;
    const cls = charClass(tokens[i]!.ch);
    while (i > 0 && charClass(tokens[i - 1]!.ch) === cls) i--;
    cur = tokens[i]!.pos;
  }
  return cur;
}

function nextTextblockStart(doc: ProseMirrorNode, afterEnd: number): number | null {
  const limit = doc.content.size;
  for (let p = afterEnd + 1; p <= limit; p++) {
    const $p = doc.resolve(p);
    if ($p.parent.isTextblock && $p.start() > afterEnd) {
      return $p.start();
    }
  }
  return null;
}

function prevTextblockEnd(doc: ProseMirrorNode, beforeStart: number): number | null {
  for (let p = beforeStart - 1; p >= 0; p--) {
    const $p = doc.resolve(p);
    if ($p.parent.isTextblock && $p.end() < beforeStart) {
      return $p.end();
    }
  }
  return null;
}

function moveHorizontal(doc: ProseMirrorNode, pos: number, dir: 1 | -1, count: number): number {
  const { start, end } = getBlockBounds(doc, pos);
  const tokens = scanTextblock(doc, start, end);
  if (tokens.length === 0) return start;

  let cur = pos;
  for (let s = 0; s < count; s++) {
    if (dir === 1) {
      const next = tokens.find((t) => t.pos >= cur);
      if (!next) return end;
      cur = Math.min(end, next.end);
    } else {
      let prev: BlockToken | undefined;
      for (let k = tokens.length - 1; k >= 0; k--) {
        if (tokens[k]!.pos < cur) {
          prev = tokens[k];
          break;
        }
      }
      if (!prev) return start;
      cur = prev.pos;
    }
  }
  return cur;
}

function moveVertical(view: EditorView, pos: number, dir: 1 | -1, count: number): number {
  const { doc } = view.state;
  let cur = pos;
  for (let s = 0; s < count; s++) {
    const { start, end } = getBlockBounds(doc, cur);
    const colOffset = cur - start;
    if (dir === 1) {
      const nextStart = nextTextblockStart(doc, end);
      if (nextStart === null) return end;
      const nextBounds = getBlockBounds(doc, nextStart);
      cur = Math.min(nextBounds.end, nextBounds.start + colOffset);
    } else {
      const prevEnd = prevTextblockEnd(doc, start);
      if (prevEnd === null) return start;
      const prevBounds = getBlockBounds(doc, prevEnd);
      cur = Math.min(prevBounds.end, prevBounds.start + colOffset);
    }
  }
  return cur;
}

function firstNonWhitespace(doc: ProseMirrorNode, pos: number): number {
  const { start, end } = getBlockBounds(doc, pos);
  const tokens = scanTextblock(doc, start, end);
  const nonWs = tokens.find((t) => !isWhitespace(t.ch));
  return nonWs ? nonWs.pos : start;
}

function innerOrAroundWordRange(
  doc: ProseMirrorNode,
  pos: number,
  around: boolean,
): { from: number; to: number } | null {
  const { start, end } = getBlockBounds(doc, pos);
  const tokens = scanTextblock(doc, start, end);
  if (tokens.length === 0) return null;
  let idx = tokens.findIndex((t) => t.pos >= pos);
  if (idx === -1) idx = tokens.length - 1;
  const cls = charClass(tokens[idx]!.ch);
  let left = idx;
  let right = idx;
  while (left > 0 && charClass(tokens[left - 1]!.ch) === cls) left--;
  while (right + 1 < tokens.length && charClass(tokens[right + 1]!.ch) === cls) right++;
  if (around) {
    let trailing = right;
    while (trailing + 1 < tokens.length && charClass(tokens[trailing + 1]!.ch) === 0) {
      trailing++;
    }
    if (trailing > right) {
      right = trailing;
    } else {
      while (left > 0 && charClass(tokens[left - 1]!.ch) === 0) left--;
    }
  }
  return { from: tokens[left]!.pos, to: tokens[right]!.end };
}

function setSelectionAndDispatch(
  view: EditorView,
  from: number,
  to: number,
  mutate?: (tr: Transaction) => void,
): void {
  const { doc } = view.state;
  const clampedFrom = Math.max(0, Math.min(from, doc.content.size));
  const clampedTo = Math.max(0, Math.min(to, doc.content.size));
  let tr = view.state.tr;
  try {
    tr = tr.setSelection(TextSelection.create(doc, clampedFrom, clampedTo));
  } catch {
    tr = tr.setSelection(Selection.near(doc.resolve(clampedTo)));
  }
  mutate?.(tr);
  view.dispatch(tr.scrollIntoView());
}

function isAutocompletePopupOpen(): boolean {
  if (typeof document === "undefined") return false;
  return (
    document.querySelector(
      '[data-composer-menu-open="true"], [role="listbox"][data-composer-popup], [data-slot="popover-popup"][data-open]',
    ) !== null
  );
}

function deleteCurrentLines(
  view: EditorView,
  rt: VimRuntime,
  count: number,
  enterInsert: boolean,
  shouldYank = false,
): void {
  const { doc, selection } = view.state;
  const firstBounds = getBlockBounds(doc, selection.head);
  let lastEnd = firstBounds.end;
  for (let i = 1; i < count; i++) {
    const nextStart = nextTextblockStart(doc, lastEnd);
    if (nextStart === null) break;
    lastEnd = getBlockBounds(doc, nextStart).end;
  }

  if (shouldYank) {
    rt.yankText = doc.textBetween(firstBounds.start, lastEnd, "\n");
    rt.yankLinewise = true;
  }

  if (enterInsert) {
    // Clear the content of the span but keep the paragraph so we stay on the line
    const tr = view.state.tr.delete(firstBounds.start, lastEnd);
    view.dispatch(tr.scrollIntoView());
    rt.mode = "insert";
    syncModeAttribute(view, rt.mode);
    return;
  }

  // If deleting the entire document, leave an empty paragraph
  const $start = doc.resolve(firstBounds.start);
  const $end = doc.resolve(lastEnd);
  const outerFrom = firstBounds.depth > 0 ? $start.before(firstBounds.depth) : 0;
  const outerTo = firstBounds.depth > 0 ? $end.after(firstBounds.depth) : doc.content.size;

  let tr: Transaction;
  if (outerFrom === 0 && outerTo >= doc.content.size) {
    tr = view.state.tr.delete(firstBounds.start, lastEnd);
  } else {
    tr = view.state.tr.delete(outerFrom, outerTo);
    const safePos = Math.min(outerFrom, tr.doc.content.size);
    const bias = outerTo >= doc.content.size ? -1 : 1;
    tr = tr.setSelection(Selection.near(tr.doc.resolve(safePos), bias));
  }
  view.dispatch(tr.scrollIntoView());
}

function moveSelectedBlocks(view: EditorView, rt: VimRuntime, dir: 1 | -1): void {
  const { doc, selection } = view.state;
  const lo = Math.min(selection.from, selection.to);
  const hi = Math.max(selection.from, selection.to);
  const $lo = doc.resolve(lo);
  const $hi = doc.resolve(hi);
  if ($lo.depth < 1 || $hi.depth < 1) return;

  const firstIndex = $lo.index(0);
  const lastIndex = $hi.index(0);
  const total = doc.childCount;
  if (dir === -1 && firstIndex === 0) return;
  if (dir === 1 && lastIndex >= total - 1) return;

  const startPos = $lo.before(1);
  const endPos = $hi.after(1);
  const movingNodes: Array<ProseMirrorNode> = [];
  for (let i = firstIndex; i <= lastIndex; i++) {
    movingNodes.push(doc.child(i));
  }

  let tr = view.state.tr;
  if (dir === 1) {
    const neighbor = doc.child(lastIndex + 1);
    const neighborEnd = endPos + neighbor.nodeSize;
    tr = tr.replaceWith(startPos, neighborEnd, [neighbor, ...movingNodes]);
    const shift = neighbor.nodeSize;
    const newFrom = lo + shift;
    const newTo = hi + shift;
    if (rt.mode === "visual" || rt.mode === "visual-line") {
      rt.visualAnchor += shift;
      tr = tr.setSelection(TextSelection.create(tr.doc, newFrom, newTo));
    } else {
      tr = tr.setSelection(Selection.near(tr.doc.resolve(selection.head + shift)));
    }
  } else {
    const neighbor = doc.child(firstIndex - 1);
    const neighborStart = startPos - neighbor.nodeSize;
    tr = tr.replaceWith(neighborStart, endPos, [...movingNodes, neighbor]);
    const shift = -neighbor.nodeSize;
    const newFrom = lo + shift;
    const newTo = hi + shift;
    if (rt.mode === "visual" || rt.mode === "visual-line") {
      rt.visualAnchor += shift;
      tr = tr.setSelection(TextSelection.create(tr.doc, newFrom, newTo));
    } else {
      tr = tr.setSelection(Selection.near(tr.doc.resolve(selection.head + shift)));
    }
  }
  view.dispatch(tr.scrollIntoView());
}

function applyOperatorRange(
  view: EditorView,
  rt: VimRuntime,
  op: "d" | "c" | "y",
  from: number,
  to: number,
  linewise = false,
  shouldYank = false,
): void {
  const { doc } = view.state;
  let lo = Math.min(from, to);
  let hi = Math.max(from, to);

  if (linewise) {
    const startBounds = getBlockBounds(doc, lo);
    const endBounds = getBlockBounds(doc, hi);
    lo = startBounds.start;
    hi = endBounds.end;
    if (op === "y" || shouldYank) {
      rt.yankText = doc.textBetween(lo, hi, "\n");
      rt.yankLinewise = true;
    }

    if (op === "y") {
      setSelectionAndDispatch(view, lo, lo);
      return;
    }

    if (op === "c") {
      const tr = view.state.tr.delete(lo, hi);
      view.dispatch(tr.scrollIntoView());
      rt.mode = "insert";
      syncModeAttribute(view, rt.mode);
      return;
    }

    const outerFrom = startBounds.depth > 0 ? doc.resolve(lo).before(startBounds.depth) : 0;
    const outerTo = endBounds.depth > 0 ? doc.resolve(hi).after(endBounds.depth) : doc.content.size;
    let tr: Transaction;
    if (outerFrom === 0 && outerTo >= doc.content.size) {
      tr = view.state.tr.delete(lo, hi);
    } else {
      tr = view.state.tr.delete(outerFrom, outerTo);
      const safePos = Math.min(outerFrom, tr.doc.content.size);
      const bias = outerTo >= doc.content.size ? -1 : 1;
      tr = tr.setSelection(Selection.near(tr.doc.resolve(safePos), bias));
    }
    view.dispatch(tr.scrollIntoView());
    return;
  }

  if (lo === hi) {
    if (op === "c") {
      rt.mode = "insert";
      syncModeAttribute(view, rt.mode);
    }
    return;
  }

  if (op === "y" || shouldYank) {
    rt.yankText = doc.textBetween(lo, hi, "\n");
    rt.yankLinewise = false;
  }

  if (op === "y") {
    setSelectionAndDispatch(view, lo, lo);
    return;
  }

  const tr = view.state.tr.delete(lo, hi);
  const safePos = Math.min(lo, tr.doc.content.size);
  tr.setSelection(Selection.near(tr.doc.resolve(safePos)));
  view.dispatch(tr.scrollIntoView());

  if (op === "c") {
    rt.mode = "insert";
    syncModeAttribute(view, rt.mode);
  }
}

export const ComposerVimExtension = Extension.create({
  name: "t3CustomComposerVim",

  addProseMirrorPlugins() {
    const rt = createInitialRuntime();

    return [
      new Plugin({
        key: VIM_PLUGIN_KEY,

        view(editorView) {
          syncModeAttribute(editorView, rt.mode);
          const onToggle = (enabled: boolean) => {
            if (!enabled) {
              rt.mode = "insert";
              resetPending(rt);
            }
            syncModeAttribute(editorView, rt.mode);
          };
          enabledListeners.add(onToggle);
          return {
            update(view) {
              syncModeAttribute(view, rt.mode);
            },
            destroy() {
              enabledListeners.delete(onToggle);
            },
          };
        },

        props: {
          handleKeyDown(view, event) {
            if (!isComposerVimEnabled()) return false;
            if (event.isComposing) return false;
            // Never intercept Cmd/Alt shortcuts so T3 & custom navigation chords always work.
            if (event.metaKey || event.altKey) return false;

            if (rt.mode === "insert") {
              if (event.key === "Escape" && !event.ctrlKey && !event.shiftKey) {
                if (isAutocompletePopupOpen()) return false;
                event.preventDefault();
                event.stopPropagation();
                rt.mode = "normal";
                resetPending(rt);
                // Close ProseMirror history group so `u` in Normal mode undoes the insert session.
                const { head } = view.state.selection;
                const { start } = getBlockBounds(view.state.doc, head);
                const steppedBack =
                  head > start ? moveHorizontal(view.state.doc, head, -1, 1) : head;
                setSelectionAndDispatch(view, steppedBack, steppedBack, (tr) => {
                  closeHistory(tr);
                });
                syncModeAttribute(view, rt.mode);
                return true;
              }
              return false;
            }

            // Allow Ctrl+r for redo and Ctrl+a for select-all in Normal mode.
            if (event.ctrlKey) {
              const lower = event.key.toLowerCase();
              if (lower === "r" && rt.mode === "normal") {
                event.preventDefault();
                event.stopPropagation();
                redo(view.state, view.dispatch);
                return true;
              }
              if (lower === "a" && rt.mode === "normal") {
                event.preventDefault();
                event.stopPropagation();
                resetPending(rt);
                const startPos = Selection.atStart(view.state.doc).head;
                const endPos = Selection.atEnd(view.state.doc).head;
                rt.mode = "visual-line";
                rt.visualAnchor = startPos;
                setSelectionAndDispatch(view, startPos, endPos);
                syncModeAttribute(view, rt.mode);
                return true;
              }
              return false;
            }

            // Let Enter pass through to T3's send shortcut in Normal mode.
            if (event.key === "Enter" || event.key === "Tab") {
              return false;
            }

            // Escape in Visual -> Normal; Escape in Normal clears pending op or bubbles if clean.
            if (event.key === "Escape") {
              if (rt.mode === "visual" || rt.mode === "visual-line") {
                event.preventDefault();
                event.stopPropagation();
                rt.mode = "normal";
                resetPending(rt);
                const { head } = view.state.selection;
                setSelectionAndDispatch(view, head, head);
                syncModeAttribute(view, rt.mode);
                return true;
              }
              if (rt.operator || rt.pendingPrefix || rt.countBuffer) {
                event.preventDefault();
                event.stopPropagation();
                resetPending(rt);
                return true;
              }
              return false;
            }

            // Ignore bare modifier keypresses.
            if (
              event.key === "Shift" ||
              event.key === "Control" ||
              event.key === "Meta" ||
              event.key === "Alt"
            ) {
              return false;
            }

            const key = event.key;
            const { doc, selection } = view.state;
            const head = selection.head;

            // Numeric count prefix (1-9, or 0 if count already started)
            if (/^[1-9]$/.test(key) || (key === "0" && rt.countBuffer.length > 0)) {
              event.preventDefault();
              event.stopPropagation();
              rt.countBuffer += key;
              return true;
            }

            // Leader (`Space`) prefix: `Space d` cuts into yank register (d/c/x default to black hole).
            if (rt.pendingPrefix === "leader") {
              event.preventDefault();
              event.stopPropagation();
              rt.pendingPrefix = null;
              if (key === "d") {
                if (rt.mode === "visual" || rt.mode === "visual-line") {
                  const linewise = rt.mode === "visual-line";
                  const { from, to } = selection;
                  rt.mode = "normal";
                  resetPending(rt);
                  applyOperatorRange(view, rt, "d", from, to, linewise, true);
                  syncModeAttribute(view, rt.mode);
                } else {
                  rt.operator = "d";
                  rt.yankOnDelete = true;
                }
              } else {
                resetPending(rt);
              }
              return true;
            }

            if (key === " " && !rt.operator) {
              event.preventDefault();
              event.stopPropagation();
              rt.pendingPrefix = "leader";
              return true;
            }

            // Text object prefix after operator: `diw`, `daw`, `ciw`, `caw`, `yiw`, `yaw`
            if (rt.operator && (rt.pendingPrefix === "i" || rt.pendingPrefix === "a")) {
              event.preventDefault();
              event.stopPropagation();
              const op = rt.operator;
              const around = rt.pendingPrefix === "a";
              const shouldYank = rt.yankOnDelete;
              resetPending(rt);
              if (key === "w") {
                const range = innerOrAroundWordRange(doc, head, around);
                if (range)
                  applyOperatorRange(view, rt, op, range.from, range.to, false, shouldYank);
              }
              return true;
            }

            if (rt.operator && (key === "i" || key === "a")) {
              event.preventDefault();
              event.stopPropagation();
              rt.pendingPrefix = key;
              return true;
            }

            // Two-key `g` prefix (`gg`)
            if (rt.pendingPrefix === "g") {
              event.preventDefault();
              event.stopPropagation();
              rt.pendingPrefix = null;
              if (key === "g") {
                const target = Selection.atStart(doc).head;
                if (rt.operator) {
                  const op = rt.operator;
                  const shouldYank = rt.yankOnDelete;
                  resetPending(rt);
                  applyOperatorRange(view, rt, op, head, target, true, shouldYank);
                } else if (rt.mode === "visual") {
                  setSelectionAndDispatch(view, rt.visualAnchor, target);
                } else if (rt.mode === "visual-line") {
                  const anchorBounds = getBlockBounds(doc, rt.visualAnchor);
                  setSelectionAndDispatch(view, anchorBounds.end, target);
                } else {
                  setSelectionAndDispatch(view, target, target);
                }
              } else {
                resetPending(rt);
              }
              return true;
            }

            if (key === "g") {
              event.preventDefault();
              event.stopPropagation();
              rt.pendingPrefix = "g";
              return true;
            }

            // Doubled operators: dd, cc, yy (Space dd cuts to yank register)
            if (rt.operator && key === rt.operator) {
              event.preventDefault();
              event.stopPropagation();
              const count = consumeCount(rt);
              const op = rt.operator;
              const shouldYank = rt.yankOnDelete;
              resetPending(rt);
              if (op === "d") {
                deleteCurrentLines(view, rt, count, false, shouldYank);
              } else if (op === "c") {
                deleteCurrentLines(view, rt, count, true, false);
              } else if (op === "y") {
                const first = getBlockBounds(doc, head);
                let lastEnd = first.end;
                for (let i = 1; i < count; i++) {
                  const nextStart = nextTextblockStart(doc, lastEnd);
                  if (nextStart === null) break;
                  lastEnd = getBlockBounds(doc, nextStart).end;
                }
                rt.yankText = doc.textBetween(first.start, lastEnd, "\n");
                rt.yankLinewise = true;
              }
              return true;
            }

            // Resolve motion target if key is a motion
            const computeMotionTarget = (): number | null => {
              const count = consumeCount(rt);
              switch (key) {
                case "h":
                case "ArrowLeft":
                  return moveHorizontal(doc, head, -1, count);
                case "l":
                case "ArrowRight":
                  return moveHorizontal(doc, head, 1, count);
                case "j":
                case "ArrowDown":
                  return moveVertical(view, head, 1, count);
                case "k":
                case "ArrowUp":
                  return moveVertical(view, head, -1, count);
                case "w":
                  return moveWordForward(doc, head, count);
                case "b":
                  return moveWordBackward(doc, head, count);
                case "e":
                  return moveWordEnd(doc, head, count);
                case "0":
                  return getBlockBounds(doc, head).start;
                case "^":
                  return firstNonWhitespace(doc, head);
                case "$":
                  return getBlockBounds(doc, head).end;
                case "G":
                  return Selection.atEnd(doc).head;
                default:
                  return null;
              }
            };

            const isMotionKey = [
              "h",
              "j",
              "k",
              "l",
              "ArrowLeft",
              "ArrowRight",
              "ArrowUp",
              "ArrowDown",
              "w",
              "b",
              "e",
              "0",
              "^",
              "$",
              "G",
            ].includes(key);

            if (isMotionKey) {
              event.preventDefault();
              event.stopPropagation();
              const target = computeMotionTarget();
              if (target === null) return true;

              if (rt.operator) {
                const op = rt.operator;
                const shouldYank = rt.yankOnDelete;
                resetPending(rt);
                applyOperatorRange(
                  view,
                  rt,
                  op,
                  head,
                  target,
                  key === "j" || key === "k" || key === "G",
                  shouldYank,
                );
                return true;
              }

              if (rt.mode === "visual") {
                setSelectionAndDispatch(view, rt.visualAnchor, target);
                return true;
              }

              if (rt.mode === "visual-line") {
                const anchorBounds = getBlockBounds(doc, rt.visualAnchor);
                const targetBounds = getBlockBounds(doc, target);
                const from =
                  targetBounds.start >= anchorBounds.start ? anchorBounds.start : anchorBounds.end;
                const to =
                  targetBounds.start >= anchorBounds.start ? targetBounds.end : targetBounds.start;
                setSelectionAndDispatch(view, from, to);
                return true;
              }

              setSelectionAndDispatch(view, target, target);
              return true;
            }

            if (rt.mode === "visual" || rt.mode === "visual-line") {
              event.preventDefault();
              event.stopPropagation();
              if (key === "v" && rt.mode === "visual") {
                rt.mode = "normal";
                setSelectionAndDispatch(view, head, head);
                syncModeAttribute(view, rt.mode);
                return true;
              }
              if (key === "V" && rt.mode === "visual-line") {
                rt.mode = "normal";
                setSelectionAndDispatch(view, head, head);
                syncModeAttribute(view, rt.mode);
                return true;
              }
              if (key === "J") {
                moveSelectedBlocks(view, rt, 1);
                return true;
              }
              if (key === "K") {
                moveSelectedBlocks(view, rt, -1);
                return true;
              }
              if (key === "d" || key === "x" || key === "c" || key === "y") {
                const op: "d" | "c" | "y" = key === "x" ? "d" : key;
                const linewise = rt.mode === "visual-line";
                const { from, to } = selection;
                rt.mode = op === "c" ? "insert" : "normal";
                resetPending(rt);
                applyOperatorRange(view, rt, op, from, to, linewise, false);
                syncModeAttribute(view, rt.mode);
                return true;
              }
              return true;
            }

            event.preventDefault();
            event.stopPropagation();

            switch (key) {
              case "i": {
                resetPending(rt);
                rt.mode = "insert";
                syncModeAttribute(view, rt.mode);
                return true;
              }
              case "a": {
                resetPending(rt);
                const { end } = getBlockBounds(doc, head);
                const next = head < end ? moveHorizontal(doc, head, 1, 1) : end;
                setSelectionAndDispatch(view, next, next);
                rt.mode = "insert";
                syncModeAttribute(view, rt.mode);
                return true;
              }
              case "I": {
                resetPending(rt);
                const target = firstNonWhitespace(doc, head);
                setSelectionAndDispatch(view, target, target);
                rt.mode = "insert";
                syncModeAttribute(view, rt.mode);
                return true;
              }
              case "A": {
                resetPending(rt);
                const { end } = getBlockBounds(doc, head);
                setSelectionAndDispatch(view, end, end);
                rt.mode = "insert";
                syncModeAttribute(view, rt.mode);
                return true;
              }
              case "o": {
                resetPending(rt);
                const { end, depth } = getBlockBounds(doc, head);
                const insertPos = depth > 0 ? doc.resolve(end).after(depth) : doc.content.size;
                const paragraph = doc.type.schema.nodes.paragraph?.create();
                if (paragraph) {
                  try {
                    const tr = view.state.tr.insert(insertPos, paragraph);
                    tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
                    view.dispatch(tr.scrollIntoView());
                  } catch {
                    const tr = view.state.tr.insertText("\n", end);
                    view.dispatch(tr.scrollIntoView());
                  }
                }
                rt.mode = "insert";
                syncModeAttribute(view, rt.mode);
                return true;
              }
              case "O": {
                resetPending(rt);
                const { start, depth } = getBlockBounds(doc, head);
                const insertPos = depth > 0 ? doc.resolve(start).before(depth) : 0;
                const paragraph = doc.type.schema.nodes.paragraph?.create();
                if (paragraph) {
                  try {
                    const tr = view.state.tr.insert(insertPos, paragraph);
                    tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
                    view.dispatch(tr.scrollIntoView());
                  } catch {
                    const tr = view.state.tr.insertText("\n", start);
                    view.dispatch(tr.scrollIntoView());
                  }
                }
                rt.mode = "insert";
                syncModeAttribute(view, rt.mode);
                return true;
              }
              case "v": {
                resetPending(rt);
                rt.mode = "visual";
                rt.visualAnchor = head;
                const next = moveHorizontal(doc, head, 1, 1);
                setSelectionAndDispatch(view, head, next);
                syncModeAttribute(view, rt.mode);
                return true;
              }
              case "V": {
                resetPending(rt);
                rt.mode = "visual-line";
                rt.visualAnchor = head;
                const bounds = getBlockBounds(doc, head);
                setSelectionAndDispatch(view, bounds.start, bounds.end);
                syncModeAttribute(view, rt.mode);
                return true;
              }
              case "d":
              case "c":
              case "y": {
                rt.operator = key;
                return true;
              }
              case "D": {
                resetPending(rt);
                const { end } = getBlockBounds(doc, head);
                applyOperatorRange(view, rt, "d", head, end);
                return true;
              }
              case "C": {
                resetPending(rt);
                const { end } = getBlockBounds(doc, head);
                if (head === end) {
                  rt.mode = "insert";
                  syncModeAttribute(view, rt.mode);
                } else {
                  applyOperatorRange(view, rt, "c", head, end);
                }
                return true;
              }
              case "Y": {
                resetPending(rt);
                const bounds = getBlockBounds(doc, head);
                rt.yankText = doc.textBetween(bounds.start, bounds.end, "\n");
                rt.yankLinewise = true;
                return true;
              }
              case "x": {
                const count = consumeCount(rt);
                resetPending(rt);
                const target = moveHorizontal(doc, head, 1, count);
                applyOperatorRange(view, rt, "d", head, target);
                return true;
              }
              case "X": {
                const count = consumeCount(rt);
                resetPending(rt);
                const target = moveHorizontal(doc, head, -1, count);
                applyOperatorRange(view, rt, "d", target, head);
                return true;
              }
              case "s": {
                const count = consumeCount(rt);
                resetPending(rt);
                const target = moveHorizontal(doc, head, 1, count);
                applyOperatorRange(view, rt, "c", head, target);
                return true;
              }
              case "S": {
                const count = consumeCount(rt);
                resetPending(rt);
                deleteCurrentLines(view, rt, count, true);
                return true;
              }
              case "p":
              case "P": {
                resetPending(rt);
                if (!rt.yankText) return true;
                if (rt.yankLinewise) {
                  const bounds = getBlockBounds(doc, head);
                  const insertPos =
                    key === "p"
                      ? bounds.depth > 0
                        ? doc.resolve(bounds.end).after(bounds.depth)
                        : doc.content.size
                      : bounds.depth > 0
                        ? doc.resolve(bounds.start).before(bounds.depth)
                        : 0;
                  const lines = rt.yankText.split("\n");
                  const paragraphType = doc.type.schema.nodes.paragraph;
                  if (paragraphType) {
                    const nodes = lines.map((line) =>
                      line
                        ? paragraphType.create(null, doc.type.schema.text(line))
                        : paragraphType.create(),
                    );
                    const tr = view.state.tr.insert(insertPos, nodes);
                    tr.setSelection(Selection.near(tr.doc.resolve(insertPos + 1)));
                    view.dispatch(tr.scrollIntoView());
                  }
                } else {
                  const insertAt = key === "p" ? moveHorizontal(doc, head, 1, 1) : head;
                  const tr = view.state.tr.insertText(rt.yankText, insertAt);
                  view.dispatch(tr.scrollIntoView());
                }
                return true;
              }
              case "u": {
                resetPending(rt);
                undo(view.state, view.dispatch);
                return true;
              }
              case "U": {
                resetPending(rt);
                redo(view.state, view.dispatch);
                return true;
              }
              case "J": {
                resetPending(rt);
                moveSelectedBlocks(view, rt, 1);
                return true;
              }
              case "K": {
                resetPending(rt);
                moveSelectedBlocks(view, rt, -1);
                return true;
              }
              default:
                // Swallow unknown printable keys in Normal mode so they don't mutate the buffer.
                resetPending(rt);
                return true;
            }
          },
        },
      }),
    ];
  },
});
