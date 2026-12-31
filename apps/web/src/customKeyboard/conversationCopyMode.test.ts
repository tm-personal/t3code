import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  enterConversationMode,
  exitConversationMode,
  handleConversationModeKey,
  isConversationModeActive,
} from "./conversationCopyMode";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function conversation() {
  vi.stubGlobal("Node", { ELEMENT_NODE: 1, TEXT_NODE: 3 });
  const text = "one\ntwo\nend";
  const message = { innerText: text };
  const node = { nodeType: 3, textContent: text, parentElement: { closest: () => message } };
  const sel = {
    anchorNode: node as object | null,
    focusNode: node as object | null,
    anchorOffset: 5,
    focusOffset: 5,
    rangeCount: 1,
    get isCollapsed() {
      return this.anchorOffset === this.focusOffset;
    },
    getRangeAt() {
      return { startContainer: node, startOffset: Math.min(this.anchorOffset, this.focusOffset) };
    },
    collapse(target: object, offset: number) {
      this.setBaseAndExtent(target, offset, target, offset);
    },
    setBaseAndExtent(anchor: object, a: number, focus: object, b: number) {
      this.anchorNode = anchor;
      this.focusNode = focus;
      this.anchorOffset = a;
      this.focusOffset = b;
    },
    removeAllRanges() {
      this.anchorNode = this.focusNode = null;
    },
    toString() {
      return text.slice(
        Math.min(this.anchorOffset, this.focusOffset),
        Math.max(this.anchorOffset, this.focusOffset),
      );
    },
    modify(alter: string, dir: string, unit: string) {
      const sign = dir === "forward" ? 1 : -1;
      const lineStart = this.focusOffset - (this.focusOffset % 4);
      if (unit === "lineboundary") this.focusOffset = lineStart + (sign > 0 ? 3 : 0);
      else this.focusOffset += sign * (unit === "line" ? 4 : 1);
      if (this.focusOffset < 0 || this.focusOffset > text.length) this.focusNode = {};
      if (alter === "move") this.anchorOffset = this.focusOffset;
    },
  };
  const writeText = vi.fn(async (_text: string) => {});
  const view = Object.assign(new EventTarget(), {
    AbortController,
    setTimeout,
    clearTimeout,
    navigator: { clipboard: { writeText } },
  });
  const attrs = new Map<string, string>();
  const area = Object.assign(new EventTarget(), {
    nodeType: 1,
    isConnected: true,
    focus: vi.fn(),
    closest: () => null,
    contains: (target: object) => target === node || target === area,
    querySelector: () => null,
    querySelectorAll: vi.fn(() => []),
    getBoundingClientRect: () => ({ top: 0, bottom: 400, height: 400 }),
    scrollBy: vi.fn(),
    setAttribute: (key: string, value: string) => attrs.set(key, value),
    removeAttribute: (key: string) => attrs.delete(key),
  });
  const caret = { style: {}, hidden: false, setAttribute: vi.fn(), remove: vi.fn() };
  const field = { value: "", focus: vi.fn(), select: vi.fn(), remove: vi.fn() };
  const execCommand = vi.fn(() => true);
  const doc = Object.assign(new EventTarget(), {
    defaultView: view,
    activeElement: area,
    body: { appendChild: vi.fn() },
    querySelector: () => area,
    getSelection: () => sel,
    execCommand,
    createElement: (tag: string) => (tag === "textarea" ? field : caret),
    createRange: () => ({
      setStart: vi.fn(),
      setEnd: vi.fn(),
      getClientRects: () => [{ height: 20, top: 100, bottom: 120, left: 20 }],
    }),
  }) as unknown as Document;
  Object.assign(node, { ownerDocument: doc });
  Object.assign(area, { ownerDocument: doc });
  const callbacks = { focusComposer: vi.fn(), onCopied: vi.fn(), onCopyError: vi.fn() };
  const press = (key: string, ctrlKey = false) =>
    handleConversationModeKey(
      {
        key,
        ctrlKey,
        target: area,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      } as unknown as KeyboardEvent,
      callbacks,
    );
  const mode = () => attrs.get("data-conversation-mode");
  expect(enterConversationMode(doc)).toBe(true);
  return { doc, view, area, sel, caret, field, writeText, execCommand, press, mode, ...callbacks };
}

describe("conversation mode", () => {
  it("isolates windows and exits visual mode before leaving for the composer", () => {
    const a = conversation();
    const b = conversation();
    a.press("v");
    a.press("l");
    expect(a.mode()).toBe("visual");
    expect(a.sel.toString()).toBe("w");
    a.press("o");
    expect(a.sel.focusOffset).toBe(5);
    expect(b.mode()).toBe("normal");
    a.press("Escape");
    expect(a.sel.isCollapsed).toBe(true);
    expect(a.mode()).toBe("normal");
    a.press("Escape");
    expect(a.focusComposer).toHaveBeenCalledOnce();
    expect(a.sel.focusNode).toBeNull();
    expect(a.caret.remove).toHaveBeenCalledOnce();
    expect(a.press("j")).toBe(false);
    expect(isConversationModeActive(b.doc)).toBe(true);
    b.press("i");
    expect(b.focusComposer).toHaveBeenCalledOnce();
  });

  it("keeps the anchor line selected moving up, back down, and past either edge", () => {
    const h = conversation();
    h.press("V");
    expect(h.mode()).toBe("visual-line");
    expect(h.sel.toString()).toBe("two");
    h.press("k");
    expect(h.sel.toString()).toBe("one\ntwo");
    h.press("k");
    expect(h.sel.toString()).toBe("one\ntwo");
    h.press("j");
    expect(h.sel.toString()).toBe("two");
    h.press("j");
    expect(h.sel.toString()).toBe("two\nend");
    h.press("j");
    expect(h.sel.toString()).toBe("two\nend");
    h.press("V");
    expect(h.mode()).toBe("normal");
  });

  it("copies only selected text and reports success after the write", async () => {
    const h = conversation();
    const copied = Promise.withResolvers<string>();
    h.onCopied.mockImplementation(copied.resolve);
    h.press("V");
    h.press("y");
    expect(h.onCopied).not.toHaveBeenCalled();
    expect(await copied.promise).toBe("selection");
    expect(h.writeText).toHaveBeenCalledWith("two");
    expect(h.focusComposer).toHaveBeenCalledOnce();
    expect(h.mode()).toBeUndefined();
  });

  it.each([true, false])(
    "falls back to copying the message with native command result %s",
    async (ok) => {
      const h = conversation();
      h.writeText.mockRejectedValue(new Error("denied"));
      h.execCommand.mockReturnValue(ok);
      const done = Promise.withResolvers<string>();
      h.onCopied.mockImplementation(done.resolve);
      h.onCopyError.mockImplementation(() => done.resolve("failed"));
      h.press("Enter");
      expect(await done.promise).toBe(ok ? "message" : "failed");
      expect(h.field.value).toBe("one\ntwo\nend");
      expect(h.execCommand).toHaveBeenCalledWith("copy");
      expect(h.field.remove).toHaveBeenCalledOnce();
      expect(h.onCopied).toHaveBeenCalledTimes(ok ? 1 : 0);
    },
  );

  it("does not copy or clear another area's selection on exit", () => {
    const h = conversation();
    const outside = {};
    h.sel.setBaseAndExtent(outside, 1, outside, 3);
    h.press("y");
    expect(h.writeText).not.toHaveBeenCalled();
    expect(h.sel.focusNode).toBe(outside);
    exitConversationMode(h.doc, { clearSelection: true });
    expect(h.sel.focusNode).toBe(outside);
  });

  it("cancels pending scroll placement and removes the caret on focus loss", () => {
    vi.useFakeTimers();
    const h = conversation();
    h.press("d", true);
    h.area.dispatchEvent(new Event("scroll"));
    h.view.dispatchEvent(new Event("blur"));
    vi.runAllTimers();
    expect(h.area.querySelectorAll).not.toHaveBeenCalled();
    expect(h.caret.remove).toHaveBeenCalledOnce();
    expect(isConversationModeActive(h.doc)).toBe(false);
  });
});
