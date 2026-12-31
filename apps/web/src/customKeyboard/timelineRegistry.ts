import type { LegendListRef } from "@legendapp/list/react";
import { useEffect, type RefObject } from "react";
import { useStableCallback } from "../hooks/useStableCallback";

interface TimelineNavigation {
  viewport: HTMLElement | null;
  listRef: RefObject<LegendListRef | null>;
  minimapItems: ReadonlyArray<{ rowIndex: number }>;
  minimapCurrentIndex: number | null;
  navigateTimeline: () => void;
  viewOffset: number;
}

function createTimelineController(read: () => TimelineNavigation) {
  return {
    scrollHalfPage(direction: 1 | -1) {
      const node = read().listRef.current?.getScrollableNode();
      if (!node) return false;
      const step = Math.max(120, Math.round(node.clientHeight * 0.5));
      node.scrollBy({ top: step * direction, behavior: "smooth" });
      return true;
    },
    scrollToTop() {
      const { listRef, navigateTimeline } = read();
      const node = listRef.current?.getScrollableNode();
      if (!node) return false;
      navigateTimeline();
      node.scrollTo({ top: 0, behavior: "smooth" });
      return true;
    },
    scrollToBottom() {
      const node = read().listRef.current?.getScrollableNode();
      if (!node) return false;
      node.scrollTo({ top: node.scrollHeight, behavior: "smooth" });
      return true;
    },
    jumpTurn(direction: 1 | -1) {
      const { minimapItems, minimapCurrentIndex, navigateTimeline, listRef, viewOffset, viewport } =
        read();
      const last = minimapItems.length - 1;
      const current = minimapCurrentIndex ?? (direction === 1 ? -1 : last + 1);
      const target = minimapItems[Math.max(0, Math.min(last, current + direction))];
      if (!target || !listRef.current) return false;
      navigateTimeline();
      void listRef.current.scrollToIndex({
        index: target.rowIndex,
        animated: !viewport?.ownerDocument.defaultView?.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches,
        viewOffset,
      });
      return true;
    },
  };
}

const controllers = new WeakMap<Document, ReturnType<typeof createTimelineController>>();

export function useTimelineNavController(input: TimelineNavigation) {
  const read = useStableCallback(() => input);
  const doc = input.viewport?.ownerDocument;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the mounted viewport with its window's keyboard controller
  useEffect(() => {
    if (!doc) return;
    const controller = createTimelineController(read);
    controllers.set(doc, controller);
    return () => {
      if (controllers.get(doc) === controller) controllers.delete(doc);
    };
  }, [doc, read]);
}

export function getTimelineNavController(doc: Document) {
  return controllers.get(doc);
}
