import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { handleSidebarVimKey } from "./sidebarNav";

afterEach(() => vi.unstubAllGlobals());

function sidebar() {
  vi.stubGlobal("Node", { ELEMENT_NODE: 1 });
  class Key extends Event {
    constructor(type: string, init: KeyboardEventInit) {
      super(type, init);
      Object.assign(this, init.key ? { key: init.key } : {});
    }
  }
  vi.stubGlobal("KeyboardEvent", Key);
  vi.stubGlobal("PointerEvent", Event);

  const first = {
    isConnected: true,
    closest: () => null,
    getBoundingClientRect: () => ({ width: 100, height: 20 }),
    scrollIntoView: vi.fn(),
    focus: vi.fn(),
    contains: () => false,
  };
  const last = { ...first, focus: vi.fn() };
  const container = { querySelectorAll: () => [first, last] };
  const row = {
    nodeType: 1,
    dispatchEvent: vi.fn(),
    getAttribute: () => "remote:focused",
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 160, height: 20 }),
    closest(selector: string): object | null {
      if (selector.includes("workspace-area")) return container;
      if (selector === "[data-sidebar-row]" || selector === "[data-thread-item]") return row;
      return null;
    },
  };
  const doc = { activeElement: row };
  Object.assign(first, { ownerDocument: doc });
  Object.assign(last, { ownerDocument: doc });
  const callbacks = { ensureSidebarOpen: vi.fn(), focusComposer: vi.fn(), onTriageThread: vi.fn() };
  function press(key: string, timeStamp = 1, ctrlKey = false) {
    const event = {
      key,
      timeStamp,
      ctrlKey,
      target: { ownerDocument: doc },
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    };
    const handled = handleSidebarVimKey(event as unknown as KeyboardEvent, callbacks);
    expect(event.preventDefault).toHaveBeenCalledTimes(handled ? 1 : 0);
    expect(event.stopPropagation).toHaveBeenCalledTimes(handled ? 1 : 0);
    return handled;
  }
  return { first, last, row, doc, press, ...callbacks };
}

describe("sidebar Vim", () => {
  it("only jumps on consecutive g keys in the same window within 700ms", () => {
    const a = sidebar();
    const b = sidebar();
    a.press("g", 10);
    b.press("g", 100);
    a.press("g", 711);
    expect(a.first.focus).not.toHaveBeenCalled();
    expect(b.first.focus).not.toHaveBeenCalled();
    a.press("g", 800);
    expect(a.first.focus).toHaveBeenCalledOnce();
    b.press("j", 120);
    b.press("g", 200);
    expect(b.first.focus).not.toHaveBeenCalled();
    b.press("G", 300);
    expect(b.last.focus).toHaveBeenCalledOnce();
  });

  it("uses the sidebar's arrow handling, rename and context menu, then returns to the composer", () => {
    const h = sidebar();
    for (const key of ["j", "k", "h", "l", "r", "m", "Escape"]) expect(h.press(key)).toBe(true);
    expect(h.row.dispatchEvent.mock.calls.map(([event]) => event.key ?? event.type)).toEqual([
      "ArrowDown",
      "ArrowUp",
      "ArrowLeft",
      "ArrowRight",
      "F2",
      "contextmenu",
    ]);
    expect(h.focusComposer).toHaveBeenCalledOnce();
  });

  it("triages the focused environment and thread and leaves editable controls alone", () => {
    const h = sidebar();
    for (const key of ["s", "p", "z", "x"]) expect(h.press(key)).toBe(true);
    expect(h.onTriageThread.mock.calls).toEqual(
      ["settle", "pin", "snooze", "archive"].map((action) => [
        { environmentId: "remote", threadId: "focused" },
        action,
      ]),
    );
    expect(h.press("x", 1, true)).toBe(false);
    h.doc.activeElement = {
      ...h.row,
      closest: (selector) => (selector.includes("input") ? h.row : h.row.closest(selector)),
    };
    for (const key of ["j", "x", "r", "m", "Escape"]) expect(h.press(key)).toBe(false);
    expect(h.row.dispatchEvent).not.toHaveBeenCalled();
    expect(h.onTriageThread).toHaveBeenCalledTimes(4);
  });
});
