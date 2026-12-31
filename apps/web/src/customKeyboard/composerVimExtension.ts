import { Extension } from "@tiptap/core";
import { closeHistory, redo, undo } from "@tiptap/pm/history";
import { Plugin, PluginKey, Selection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import {
  applyOperatorRange,
  moveSelectedBlocks,
  openLine,
  paste,
  select,
  selectLines,
  type Operator,
  type Yank,
} from "./composerVimEdits";
import {
  currentLines,
  firstNonWhitespace,
  getBlockBounds,
  innerOrAroundWordRange,
  motionTarget,
  moveHorizontal,
} from "./composerVimMotions";

type ComposerVimMode = "insert" | "normal" | "visual" | "visual-line";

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
    // The preference still works in windows without storage access.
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
  operator: Operator | null;
  pendingPrefix: "g" | "i" | "a" | "leader" | null;
  yankOnDelete: boolean;
  countBuffer: string;
  yank: Yank | null;
}

function createInitialRuntime(): VimRuntime {
  return {
    mode: "insert",
    operator: null,
    pendingPrefix: null,
    yankOnDelete: false,
    countBuffer: "",
    yank: null,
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

function operate(
  tr: Transaction,
  rt: VimRuntime,
  op: Operator,
  range: { from: number; to: number },
  linewise = false,
) {
  const yank = applyOperatorRange(tr, op, {
    from: range.from,
    to: range.to,
    linewise,
    cut: op === "d" && rt.yankOnDelete,
  });
  if (yank) rt.yank = yank;
  rt.mode = op === "c" ? "insert" : "normal";
}

function handleInsertKey(view: EditorView, event: KeyboardEvent, rt: VimRuntime) {
  if (event.key !== "Escape" || event.ctrlKey || event.shiftKey) return false;
  if (
    view.dom.ownerDocument?.querySelector(
      '[data-composer-menu-open="true"], [role="listbox"][data-composer-popup], [data-slot="popover-popup"][data-open]',
    )
  )
    return false;

  rt.mode = "normal";
  resetPending(rt);
  const { doc, selection, tr } = view.state;
  const pos = moveHorizontal(doc, selection.head, -1, 1);
  view.dispatch(select(closeHistory(tr), pos).scrollIntoView());
  return true;
}

function handleVisualKey(tr: Transaction, rt: VimRuntime, key: string) {
  const linewise = rt.mode === "visual-line";
  switch (key) {
    case "v":
    case "V":
      if ((key === "V") === linewise) {
        rt.mode = "normal";
        select(tr, tr.selection.head);
      }
      break;
    case "J":
    case "K":
      moveSelectedBlocks(tr, key === "J" ? 1 : -1);
      break;
    case "d":
    case "x":
    case "c":
    case "y":
      operate(tr, rt, key === "x" ? "d" : key, tr.selection, linewise);
      break;
  }
}

function handleNormalKey(tr: Transaction, rt: VimRuntime, key: string, count: number) {
  const {
    doc,
    selection: { head },
  } = tr;
  switch (key) {
    case "i":
    case "a":
    case "I":
    case "A": {
      rt.mode = "insert";
      closeHistory(tr);
      if (key === "a") select(tr, moveHorizontal(doc, head, 1, 1));
      else if (key === "I") select(tr, firstNonWhitespace(doc, head));
      else if (key === "A") select(tr, getBlockBounds(doc, head).end);
      else select(tr, head);
      break;
    }
    case "o":
    case "O":
      rt.mode = "insert";
      openLine(tr, key === "o");
      break;
    case "v":
      rt.mode = "visual";
      select(tr, head, moveHorizontal(doc, head, 1, 1));
      break;
    case "V":
      rt.mode = "visual-line";
      selectLines(tr, head, head);
      break;
    case "D":
    case "C":
      operate(tr, rt, key === "D" ? "d" : "c", { from: head, to: getBlockBounds(doc, head).end });
      break;
    case "Y":
      operate(tr, rt, "y", currentLines(doc, head, 1), true);
      select(tr, head);
      break;
    case "x":
    case "X":
    case "s":
      operate(tr, rt, key === "s" ? "c" : "d", {
        from: head,
        to: moveHorizontal(doc, head, key === "X" ? -1 : 1, count),
      });
      break;
    case "S":
      operate(tr, rt, "c", currentLines(doc, head, count), true);
      break;
    case "p":
    case "P":
      if (rt.yank) paste(tr, rt.yank, key === "p");
      break;
    case "J":
    case "K":
      moveSelectedBlocks(tr, key === "J" ? 1 : -1);
      break;
  }
}

function handleMotion(tr: Transaction, rt: VimRuntime, key: string, target: number) {
  const { anchor, head } = tr.selection;
  if (rt.operator) {
    const linewise = key === "j" || key === "k" || key === "G" || key === "gg";
    operate(tr, rt, rt.operator, { from: head, to: target }, linewise);
  } else if (rt.mode === "visual-line") {
    selectLines(tr, anchor, target);
  } else {
    select(tr, rt.mode === "visual" ? anchor : target, target);
  }
}

function handleCommand(tr: Transaction, rt: VimRuntime, key: string) {
  const {
    doc,
    selection: { head },
  } = tr;
  const count = Number(rt.countBuffer) || 1;
  if (rt.operator && (rt.pendingPrefix === "i" || rt.pendingPrefix === "a")) {
    if (key === "w") {
      const range = innerOrAroundWordRange(doc, head, rt.pendingPrefix === "a");
      if (range) operate(tr, rt, rt.operator, range);
    }
    return;
  }
  if (rt.operator && key === rt.operator) {
    operate(tr, rt, rt.operator, currentLines(doc, head, count), true);
    if (rt.operator === "y") select(tr, head);
    return;
  }
  const target = motionTarget(doc, head, key, count);
  if (target !== null) handleMotion(tr, rt, key, target);
  else if (rt.mode === "normal") handleNormalKey(tr, rt, key, count);
  else handleVisualKey(tr, rt, key);
}

function handlePrefix(rt: VimRuntime, key: string) {
  if (/^[1-9]$/.test(key) || (key === "0" && rt.countBuffer)) {
    rt.countBuffer = String(Math.min(99, Number(rt.countBuffer + key)));
    return true;
  }
  if (rt.pendingPrefix === "leader") {
    rt.pendingPrefix = null;
    if (key !== "d") {
      resetPending(rt);
      return true;
    }
    rt.yankOnDelete = true;
  }
  if (rt.pendingPrefix) return false;
  if (key === " " && !rt.operator) {
    rt.pendingPrefix = "leader";
    return true;
  }
  if (key === "g" || (rt.operator && (key === "i" || key === "a"))) {
    rt.pendingPrefix = key;
    return true;
  }
  if (rt.mode === "normal" && !rt.operator && (key === "d" || key === "c" || key === "y")) {
    rt.operator = key;
    return true;
  }
  return false;
}

function handleCommandKey(view: EditorView, event: KeyboardEvent, rt: VimRuntime) {
  const { key } = event;
  const { state } = view;
  if (event.ctrlKey) {
    if (rt.mode !== "normal") return false;
    switch (key.toLowerCase()) {
      case "r":
        resetPending(rt);
        redo(state, view.dispatch);
        return true;
      case "a":
        resetPending(rt);
        rt.mode = "visual-line";
        view.dispatch(
          select(
            state.tr,
            Selection.atStart(state.doc).head,
            Selection.atEnd(state.doc).head,
          ).scrollIntoView(),
        );
        return true;
      default:
        return false;
    }
  }
  if (["Enter", "Tab", "Shift", "Control", "Meta", "Alt"].includes(key)) return false;
  if (key === "Escape") {
    const hadPending = Boolean(rt.operator || rt.pendingPrefix || rt.countBuffer);
    resetPending(rt);
    if (rt.mode !== "normal") {
      rt.mode = "normal";
      view.dispatch(select(state.tr, state.selection.head).scrollIntoView());
      return true;
    }
    return hadPending;
  }
  if (handlePrefix(rt, key)) return true;
  if (rt.pendingPrefix === "g" && key !== "g") {
    resetPending(rt);
    return true;
  }
  if (rt.mode === "normal" && !rt.pendingPrefix && (key === "u" || key === "U")) {
    resetPending(rt);
    const command = key === "u" ? undo : redo;
    command(state, view.dispatch);
    return true;
  }
  const tr = state.tr;
  handleCommand(tr, rt, rt.pendingPrefix === "g" ? "gg" : key);
  resetPending(rt);
  if (tr.docChanged || tr.selectionSet) view.dispatch(tr.scrollIntoView());
  return true;
}

export const ComposerVimExtension = Extension.create({
  name: "t3CustomComposerVim",

  addProseMirrorPlugins() {
    const rt = createInitialRuntime();
    return [
      new Plugin({
        key: VIM_PLUGIN_KEY,
        view(view) {
          syncModeAttribute(view, rt.mode);
          const onToggle = (enabled: boolean) => {
            if (!enabled) {
              rt.mode = "insert";
              resetPending(rt);
            }
            syncModeAttribute(view, rt.mode);
          };
          enabledListeners.add(onToggle);
          return {
            destroy() {
              enabledListeners.delete(onToggle);
            },
          };
        },
        props: {
          handleKeyDown(view, event) {
            if (!isComposerVimEnabled() || event.isComposing || event.metaKey || event.altKey)
              return false;
            const mode = rt.mode;
            const handled =
              mode === "insert"
                ? handleInsertKey(view, event, rt)
                : handleCommandKey(view, event, rt);
            if (!handled) return false;
            event.preventDefault();
            event.stopPropagation();
            if (mode !== rt.mode) syncModeAttribute(view, rt.mode);
            return true;
          },
        },
      }),
    ];
  },
});
