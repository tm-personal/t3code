import { history } from "@tiptap/pm/history";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { describe, expect, it } from "vite-plus/test";

import { ComposerVimExtension, toggleComposerVimEnabled } from "./composerVimExtension";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "(text | mention)*", group: "block" },
    text: { inline: true },
    mention: { inline: true, atom: true, attrs: { label: { default: "@file" } } },
  },
});

function createHarness(lines: ReadonlyArray<string>, initialCursor?: number) {
  const paragraphs = lines.map((line) =>
    line.length > 0 ? schema.node("paragraph", null, schema.text(line)) : schema.node("paragraph"),
  );
  const doc = schema.node("doc", null, paragraphs);
  const plugins = ComposerVimExtension.config.addProseMirrorPlugins!.call({
    name: ComposerVimExtension.name,
    options: {},
    storage: {},
    editor: {} as never,
    type: null,
    parent: undefined,
  });
  const vimPlugin = plugins[0]!;
  let state = EditorState.create({
    doc,
    selection: TextSelection.create(doc, initialCursor ?? 1),
    plugins: [history(), vimPlugin],
  });

  const attrs = new Map<string, string>();
  const dom = {
    setAttribute: (name: string, value: string) => attrs.set(name, value),
    removeAttribute: (name: string) => attrs.delete(name),
  } as unknown as HTMLElement;

  const view = {
    get state() {
      return state;
    },
    dom,
    dispatch(tr: Transaction) {
      state = state.apply(tr);
    },
  } as unknown as EditorView;

  const viewLifecycle = vimPlugin.spec.view?.(view);

  const press = (
    key: string,
    opts?: { ctrlKey?: boolean; shiftKey?: boolean; metaKey?: boolean; altKey?: boolean },
  ) => {
    let prevented = false;
    let stopped = false;
    const event = {
      key,
      ctrlKey: opts?.ctrlKey ?? false,
      shiftKey: opts?.shiftKey ?? false,
      metaKey: opts?.metaKey ?? false,
      altKey: opts?.altKey ?? false,
      isComposing: false,
      preventDefault: () => {
        prevented = true;
      },
      stopPropagation: () => {
        stopped = true;
      },
    } as unknown as KeyboardEvent;
    const handled = vimPlugin.props.handleKeyDown?.call(vimPlugin, view, event) ?? false;
    return { handled, prevented, stopped };
  };

  const text = () => state.doc.textBetween(0, state.doc.content.size, "\n");
  const mode = () => attrs.get("data-vim-mode") ?? null;
  const cursor = () => state.selection.head;
  const cleanup = () => viewLifecycle?.destroy?.();

  return { press, text, mode, cursor, getState: () => state, cleanup };
}

describe("ComposerVimExtension", () => {
  it("exits insert mode on Esc without letting Esc bubble to thread.stop", () => {
    const h = createHarness(["hello world"], 6);
    expect(h.mode()).toBe("insert");

    const res = h.press("Escape");
    expect(res.handled).toBe(true);
    expect(res.prevented).toBe(true);
    expect(res.stopped).toBe(true);
    expect(h.mode()).toBe("normal");
    expect(h.cursor()).toBe(5);
    h.cleanup();
  });

  it("supports motions with counts across words and lines", () => {
    const h = createHarness(["  alpha beta gamma", "second line", "third line"], 1);
    h.press("Escape");

    h.press("^");
    expect(h.cursor()).toBe(3);

    h.press("2");
    h.press("w");
    expect(h.cursor()).toBe(14);

    h.press("b");
    expect(h.cursor()).toBe(9);

    h.press("j");
    expect(h.cursor()).toBeGreaterThan(20);

    h.press("g");
    h.press("g");
    expect(h.cursor()).toBe(1);

    h.press("G");
    expect(h.cursor()).toBe(h.getState().doc.content.size - 1);
    h.cleanup();
  });

  it("supports operators, text objects, yank/paste, undo/redo, and join", () => {
    const h = createHarness(["one two three", "second line", "third line"], 5);
    h.press("Escape");
    h.press("w"); // cursor on "two"

    // Delete inner word
    h.press("d");
    h.press("i");
    h.press("w");
    expect(h.text()).toBe("one  three\nsecond line\nthird line");

    // Undo and redo
    h.press("u");
    expect(h.text()).toBe("one two three\nsecond line\nthird line");
    h.press("r", { ctrlKey: true });
    expect(h.text()).toBe("one  three\nsecond line\nthird line");

    // Undo back and delete whole line + paste below
    h.press("u");
    h.press("d");
    h.press("d");
    expect(h.text()).toBe("second line\nthird line");

    h.press("p");
    expect(h.text()).toBe("second line\none two three\nthird line");

    // Join lines with J
    h.press("g");
    h.press("g");
    h.press("J");
    expect(h.text()).toBe("second line one two three\nthird line");
    h.cleanup();
  });

  it("deletes full lines in Visual-Line mode and linewise motions like dj", () => {
    const h = createHarness(["line 1", "line 2", "line 3"], 1);
    h.press("Escape");

    h.press("V");
    expect(h.mode()).toBe("visual-line");
    h.press("j");
    h.press("d");
    expect(h.mode()).toBe("normal");
    expect(h.text()).toBe("line 3");

    // Undo and test dj
    h.press("u");
    expect(h.text()).toBe("line 1\nline 2\nline 3");
    h.press("g");
    h.press("g");
    h.press("d");
    h.press("j");
    expect(h.text()).toBe("line 3");
    h.cleanup();
  });

  it("supports o, O, A, I, and s on empty lines to enter insert mode", () => {
    const h = createHarness(["hello"], 1);
    h.press("Escape");

    h.press("o");
    expect(h.mode()).toBe("insert");
    expect(h.text()).toBe("hello\n");

    h.press("Escape");
    h.press("s");
    expect(h.mode()).toBe("insert");

    h.press("Escape");
    h.press("O");
    expect(h.mode()).toBe("insert");
    expect(h.text()).toBe("hello\n\n");
    h.cleanup();
  });

  it("passes keys through when toggled off", () => {
    const h = createHarness(["hello"], 3);
    const enabledAfterFirst = toggleComposerVimEnabled();
    expect(enabledAfterFirst).toBe(false);
    expect(h.mode()).toBe(null);

    const res = h.press("Escape");
    expect(res.handled).toBe(false);

    // Restore enabled state for subsequent tests
    expect(toggleComposerVimEnabled()).toBe(true);
    expect(h.mode()).toBe("insert");
    h.cleanup();
  });
});
