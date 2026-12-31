import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";

export function textPosition(doc: ProseMirrorNode, pos: number) {
  const resolved = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  if (!resolved.parent.inlineContent) {
    return (
      Selection.findFrom(resolved, 1, true) ??
      Selection.findFrom(resolved, -1, true) ??
      Selection.near(resolved)
    ).$head;
  }
  // ProseMirror columns are UTF-16 offsets. Vertical motion can land inside a surrogate pair.
  if (resolved.textOffset) {
    const text = resolved.parent.child(resolved.index()).text;
    if (text && /[\uDC00-\uDFFF]/.test(text[resolved.textOffset] ?? ""))
      return doc.resolve(resolved.pos - 1);
  }
  return resolved;
}

export function getBlockBounds(doc: ProseMirrorNode, pos: number) {
  const $pos = textPosition(doc, pos);
  return { start: $pos.start(), end: $pos.end() };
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
      let pos = nodePos;
      for (const ch of node.text) {
        tokens.push({ pos, end: pos + ch.length, ch });
        pos += ch.length;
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

function charClass(ch: string) {
  if (isWhitespace(ch)) return 0;
  if (ch === "\uFFFC") return 3;
  if (/[A-Za-z0-9_]/.test(ch)) return 1;
  return 2;
}

type WordMotion = "w" | "b" | "e";

function wordIndex(tokens: BlockToken[], i: number, key: WordMotion) {
  if (key === "b") {
    if (i === 0) return -1;
    i--;
    while (i > 0 && isWhitespace(tokens[i]!.ch)) i--;
    const cls = charClass(tokens[i]!.ch);
    while (i > 0 && charClass(tokens[i - 1]!.ch) === cls) i--;
    return i;
  }

  if (key === "w" && i < tokens.length) {
    const cls = charClass(tokens[i]!.ch);
    while (i < tokens.length && charClass(tokens[i]!.ch) === cls) i++;
  } else if (key === "e" && i + 1 < tokens.length) {
    i++;
  }
  while (i < tokens.length && isWhitespace(tokens[i]!.ch)) i++;
  if (key === "e" && i < tokens.length) {
    const cls = charClass(tokens[i]!.ch);
    while (i + 1 < tokens.length && charClass(tokens[i + 1]!.ch) === cls) i++;
  }
  return i;
}

function moveWord(doc: ProseMirrorNode, pos: number, key: WordMotion, count: number) {
  let cur = pos;
  while (count > 0) {
    const { start, end } = getBlockBounds(doc, cur);
    const tokens = scanTextblock(doc, start, end);
    const found = tokens.findIndex((token) => token.pos >= cur);
    let i = found === -1 ? tokens.length : found;
    while (count > 0) {
      count--;
      i = wordIndex(tokens, i, key);
      const token = tokens[i];
      if (!token) {
        const next = key === "b" ? prevTextblockEnd(doc, start) : nextTextblockStart(doc, end);
        if (next === null) return key === "b" ? start : end;
        cur = next;
        break;
      }
      cur = key === "e" ? token.end : token.pos;
      if (key === "e") i++;
    }
  }
  return cur;
}

function nextTextblockStart(doc: ProseMirrorNode, end: number) {
  if (end >= doc.content.size) return null;
  return Selection.findFrom(doc.resolve(end + 1), 1, true)?.head ?? null;
}

function prevTextblockEnd(doc: ProseMirrorNode, start: number) {
  if (!start) return null;
  return Selection.findFrom(doc.resolve(start - 1), -1, true)?.head ?? null;
}

export function currentLines(doc: ProseMirrorNode, head: number, count: number) {
  const first = getBlockBounds(doc, head);
  let to = first.end;
  for (let i = 1; i < count; i++) {
    const next = nextTextblockStart(doc, to);
    if (next === null) break;
    to = getBlockBounds(doc, next).end;
  }
  return { from: first.start, to };
}

export function moveHorizontal(
  doc: ProseMirrorNode,
  pos: number,
  dir: 1 | -1,
  count: number,
): number {
  const { start, end } = getBlockBounds(doc, pos);
  const tokens = scanTextblock(doc, start, end);
  const index = tokens.findIndex((token) => token.end > pos);
  const target = (index < 0 ? tokens.length : index) + dir * count;
  return target < 0 ? start : (tokens[target]?.pos ?? end);
}

function moveVertical(doc: ProseMirrorNode, pos: number, dir: 1 | -1, count: number): number {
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

export function firstNonWhitespace(doc: ProseMirrorNode, pos: number): number {
  const { start, end } = getBlockBounds(doc, pos);
  const tokens = scanTextblock(doc, start, end);
  const nonWs = tokens.find((t) => !isWhitespace(t.ch));
  return nonWs ? nonWs.pos : start;
}

export function innerOrAroundWordRange(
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

export function motionTarget(doc: ProseMirrorNode, head: number, key: string, count: number) {
  switch (key) {
    case "h":
    case "ArrowLeft":
      return moveHorizontal(doc, head, -1, count);
    case "l":
    case "ArrowRight":
      return moveHorizontal(doc, head, 1, count);
    case "j":
    case "ArrowDown":
      return moveVertical(doc, head, 1, count);
    case "k":
    case "ArrowUp":
      return moveVertical(doc, head, -1, count);
    case "w":
    case "b":
    case "e":
      return moveWord(doc, head, key, count);
    case "0":
      return getBlockBounds(doc, head).start;
    case "^":
      return firstNonWhitespace(doc, head);
    case "$":
      return getBlockBounds(doc, head).end;
    case "gg":
      return Selection.atStart(doc).head;
    case "G":
      return Selection.atEnd(doc).head;
    default:
      return null;
  }
}
