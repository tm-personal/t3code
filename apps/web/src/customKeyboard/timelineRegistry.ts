/**
 * Registry connecting the active MessagesTimeline instance to custom keyboard
 * scrolling and turn-jumping commands without coupling MessagesTimeline to keymaps.
 */
export interface TimelineNavController {
  scrollBy: (deltaY: number) => boolean;
  scrollHalfPage: (direction: 1 | -1) => boolean;
  scrollToTop: () => boolean;
  scrollToBottom: () => boolean;
  jumpTurn: (direction: 1 | -1) => boolean;
}

const controllers = new WeakMap<Document, TimelineNavController>();

export function registerTimelineNavController(
  doc: Document,
  controller: TimelineNavController,
): () => void {
  controllers.set(doc, controller);
  return () => {
    if (controllers.get(doc) === controller) {
      controllers.delete(doc);
    }
  };
}

export function getTimelineNavController(doc: Document = document): TimelineNavController | null {
  return controllers.get(doc) ?? null;
}
