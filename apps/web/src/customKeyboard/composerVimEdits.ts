import { closeHistory } from "@tiptap/pm/history";
import type { Slice } from "@tiptap/pm/model";
import { Selection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { getBlockBounds, moveHorizontal, textPosition } from "./composerVimMotions";

export type Operator = "d" | "c" | "y";
export interface Yank {
  slice: Slice;
  linewise: boolean;
}

export function select(tr: Transaction, anchor: number, head = anchor) {
  return tr.setSelection(
    TextSelection.between(textPosition(tr.doc, anchor), textPosition(tr.doc, head)),
  );
}

export function selectLines(tr: Transaction, anchor: number, head: number) {
  const first = getBlockBounds(tr.doc, anchor);
  const last = getBlockBounds(tr.doc, head);
  return first.start <= last.start
    ? select(tr, first.start, last.end)
    : select(tr, first.end, last.start);
}

export function applyOperatorRange(
  tr: Transaction,
  op: Operator,
  range: { from: number; to: number; linewise?: boolean; cut?: boolean },
): Yank | null {
  const { doc } = tr;
  const { linewise = false, cut = false } = range;
  const $from = textPosition(doc, Math.min(range.from, range.to));
  const $to = textPosition(doc, Math.max(range.from, range.to));
  const from = linewise ? $from.start() : $from.pos;
  const to = linewise ? $to.end() : $to.pos;
  if (!linewise && from === to) return null;

  const start = linewise ? $from.before() : from;
  const end = linewise ? $to.after() : to;
  const yank = op === "y" || cut ? { slice: doc.slice(start, end), linewise } : null;
  if (op === "y") {
    select(tr, from);
    return yank;
  }

  closeHistory(tr);
  if (linewise && op === "d" && (start > 0 || end < doc.content.size)) {
    tr.delete(start, end);
    const pos = tr.mapping.map(start);
    tr.setSelection(Selection.near(tr.doc.resolve(pos), end === doc.content.size ? -1 : 1));
  } else {
    tr.delete(from, to);
    select(tr, tr.mapping.map(from));
  }
  return yank;
}

export function moveSelectedBlocks(tr: Transaction, dir: 1 | -1) {
  const { doc, selection } = tr;
  const { $from, $to, anchor, head } = selection;
  if (!$from.depth || !$to.depth) return;
  const first = $from.index(0);
  const last = $to.index(0);
  const neighbor = doc.maybeChild(dir === 1 ? last + 1 : first - 1);
  if (!neighbor) return;

  const start = $from.before(1);
  const end = $to.after(1);
  const moving = doc.content.cut(start, end);
  const shift = dir * neighbor.nodeSize;
  closeHistory(tr);
  if (dir === 1) {
    tr.replaceWith(start, end + shift, moving.addToStart(neighbor));
  } else {
    tr.replaceWith(start + shift, end, moving.addToEnd(neighbor));
  }
  select(tr, anchor + shift, head + shift);
}

function lineInsertionPoint(tr: Transaction, after: boolean) {
  const head = textPosition(tr.doc, tr.selection.head);
  return after ? head.after() : head.before();
}

export function openLine(tr: Transaction, after: boolean) {
  const paragraph = tr.doc.type.schema.nodes.paragraph;
  if (!paragraph) return;
  const pos = lineInsertionPoint(tr, after);
  closeHistory(tr).insert(pos, paragraph.create());
  select(tr, pos + 1);
}

export function paste(tr: Transaction, yank: Yank, after: boolean) {
  closeHistory(tr);
  if (yank.linewise) {
    const pos = lineInsertionPoint(tr, after);
    tr.replace(pos, pos, yank.slice);
    select(tr, pos + 1);
  } else {
    const { head } = tr.selection;
    const pos = after ? moveHorizontal(tr.doc, head, 1, 1) : head;
    tr.replace(pos, pos, yank.slice);
  }
}
