export interface ConversationView {
  mode: "normal" | "visual" | "visual-line";
  area: HTMLElement;
  scroller: HTMLElement;
  caret: HTMLDivElement;
}

export function inside(
  area: HTMLElement,
  sel: Selection | null,
): sel is Selection & { anchorNode: Node; focusNode: Node } {
  return !!sel && area.contains(sel.anchorNode) && area.contains(sel.focusNode);
}

function activeCaretRect(sel: Selection): DOMRect | null {
  if (!sel.focusNode) return null;
  const range = sel.focusNode.ownerDocument!.createRange();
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

export function updateCaret(state: ConversationView, reveal = false) {
  const { area, scroller, caret } = state;
  const sel = area.ownerDocument.getSelection();
  const rect = inside(area, sel) && (reveal || sel.isCollapsed) ? activeCaretRect(sel) : null;
  if (!rect) {
    caret.hidden = true;
    return;
  }
  const vp = scroller.getBoundingClientRect();
  const pad = Math.min(48, vp.height / 4);
  let currentRect = rect;
  if (reveal) {
    const delta =
      rect.top < vp.top + pad
        ? rect.top - vp.top - pad
        : Math.max(0, rect.bottom - vp.bottom + pad);
    if (delta) {
      scroller.scrollBy({ top: delta, behavior: "auto" });
      currentRect = (sel ? activeCaretRect(sel) : null) ?? rect;
    }
  }
  caret.hidden =
    state.mode !== "normal" || currentRect.bottom < vp.top || currentRect.top > vp.bottom;
  if (!caret.hidden) {
    caret.style.left = `${Math.round(currentRect.left)}px`;
    caret.style.top = `${Math.round(currentRect.top)}px`;
    caret.style.height = `${Math.max(14, Math.round(currentRect.height))}px`;
  }
}

function firstTextNodeIn(root: Element): Text | null {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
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

export function placeCaret(state: ConversationView, edge: "bottom" | "top" | "center") {
  const { scroller } = state;
  const vp = scroller.getBoundingClientRect();
  const rows = Array.from(
    scroller.querySelectorAll<HTMLElement>("[data-message-id], [data-timeline-row-id]"),
  );

  const visibleRows = rows.filter((row) => {
    const r = row.getBoundingClientRect();
    return r.height > 0 && r.bottom > vp.top + 8 && r.top < vp.bottom - 8;
  });

  if (visibleRows.length === 0) return false;

  const sel = scroller.ownerDocument.getSelection();
  if (!sel) return false;
  if (edge === "bottom") visibleRows.reverse();
  if (edge === "center") {
    const middle = Math.floor(visibleRows.length / 2);
    visibleRows.unshift(...visibleRows.splice(middle, 1));
  }
  for (const row of visibleRows) {
    const container = row.querySelector("[data-thread-find-text]");
    const text = (container && firstTextNodeIn(container)) ?? firstTextNodeIn(row);
    if (!text) continue;
    const leading = text.textContent?.match(/^\s*/)?.[0].length ?? 0;
    sel.collapse(text, leading);
    return true;
  }
  return false;
}
