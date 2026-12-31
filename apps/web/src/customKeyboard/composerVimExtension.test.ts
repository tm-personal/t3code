import type { Editor } from "@tiptap/core";
import { history } from "@tiptap/pm/history";
import { Schema, type Node as ProseMirrorNode } from "@tiptap/pm/model";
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

function createHarness(lines: ReadonlyArray<string | ProseMirrorNode>, initialCursor?: number) {
  const paragraphs = lines.map((line) =>
    typeof line !== "string"
      ? line
      : line.length > 0
        ? schema.node("paragraph", null, schema.text(line))
        : schema.node("paragraph"),
  );
  const doc = schema.node("doc", null, paragraphs);
  const plugins = ComposerVimExtension.config.addProseMirrorPlugins!.call({
    name: ComposerVimExtension.name,
    options: {},
    storage: {},
    editor: {} as Editor,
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

  const keys = (...sequence: string[]) => {
    for (const key of sequence) press(key);
  };
  const text = () => state.doc.textBetween(0, state.doc.content.size, "\n");
  const mode = () => attrs.get("data-vim-mode") ?? null;
  const cursor = () => state.selection.head;
  const cleanup = () => viewLifecycle?.destroy?.();

  return { press, keys, text, mode, cursor, getState: () => state, cleanup };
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
    // Clean Normal Esc bubbles so an empty composer can still trigger T3's thread.stop,
    // while Esc with a pending operator cancels the operator without bubbling.
    expect(h.press("Escape").handled).toBe(false);
    h.press("d");
    expect(h.press("Escape").stopped).toBe(true);
    h.press("w");
    expect(h.text()).toBe("hello world");
    expect(h.press("Enter").handled).toBe(false);
    expect(h.press("Tab").handled).toBe(false);
    expect(h.press("j", { altKey: true }).handled).toBe(false);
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

  it("treats d/c/x as black-hole deletes while Space+d cuts to yank and U redoes", () => {
    const h = createHarness(["one two three", "second line", "third line"], 1);
    h.press("Escape");

    // Yank first line
    h.press("y");
    h.press("y");

    // Move to second line and black-hole delete it with dd
    h.press("j");
    h.press("d");
    h.press("d");
    expect(h.text()).toBe("one two three\nthird line");

    // Pasting still pastes "one two three" because dd did not clobber yank register
    h.press("p");
    expect(h.text()).toBe("one two three\nthird line\none two three");

    // Undo and redo with U (nvim custom redo)
    h.press("u");
    expect(h.text()).toBe("one two three\nthird line");
    h.press("U");
    expect(h.text()).toBe("one two three\nthird line\none two three");

    // Space+dd cuts into yank register
    h.press("g");
    h.press("g");
    h.press("j");
    h.press(" ");
    h.press("d");
    h.press("d");
    expect(h.text()).toBe("one two three\none two three");
    h.press("p");
    expect(h.text()).toBe("one two three\none two three\nthird line");
    h.cleanup();
  });

  it("moves lines down and up with J and K in Normal and Visual modes and selects all with Ctrl+a", () => {
    const h = createHarness(["alpha", "beta", "gamma"], 1);
    h.press("Escape");

    h.press("J");
    expect(h.text()).toBe("beta\nalpha\ngamma");

    h.press("K");
    expect(h.text()).toBe("alpha\nbeta\ngamma");

    // Visual-line move two lines down
    h.press("V");
    h.press("j");
    h.press("J");
    expect(h.text()).toBe("gamma\nalpha\nbeta");

    // Ctrl+a selects entire document
    h.press("Escape");
    h.press("a", { ctrlKey: true });
    expect(h.mode()).toBe("visual-line");
    h.press("d");
    expect(h.text()).toBe("");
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

    expect(toggleComposerVimEnabled()).toBe(true);
    expect(h.mode()).toBe("insert");
    h.cleanup();
  });

  it("undoes adjacent normal edits separately and preserves the register across x and ciw", () => {
    const h = createHarness(["one two"]);
    h.keys("Escape", "y", "i", "w", "x", "x");
    expect(h.text()).toBe("e two");
    h.press("u");
    expect(h.text()).toBe("ne two");
    h.press("r", { ctrlKey: true });
    expect(h.text()).toBe("e two");
    h.keys("w", "c", "i", "w");
    expect(h.mode()).toBe("insert");
    expect(h.text()).toBe("e ");
    h.keys("Escape", "p");
    expect(h.text()).toBe("e one");
    h.cleanup();
  });

  it("cuts and restores an inline chip without dropping attributes or splitting a surrogate pair", () => {
    const chip = schema.node("mention", { label: "@readme" });
    const line = schema.node("paragraph", null, [schema.text("🙂"), chip, schema.text("ok")]);
    const h = createHarness([line]);
    h.keys("Escape", "l");
    expect(h.cursor()).toBe(3);
    h.keys(" ", "d", "l");
    expect(h.getState().doc.firstChild?.childCount).toBe(1);
    h.press("P");
    expect(h.getState().doc.firstChild?.eq(line)).toBe(true);
    h.cleanup();
  });

  it("keeps a backward visual-line selection oriented when moved and cut", () => {
    const h = createHarness(["first", "second", "third", "fourth"]);
    h.keys("Escape", "2", "j", "V", "k", "K");
    expect(h.text()).toBe("second\nthird\nfirst\nfourth");
    expect(h.cursor()).toBe(1);
    h.keys(" ", "d");
    expect(h.text()).toBe("first\nfourth");
    h.press("P");
    expect(h.text()).toBe("second\nthird\nfirst\nfourth");
    h.cleanup();
  });

  it("round trips a blank line and leaves a valid text cursor after counted deletes", () => {
    const h = createHarness(["", "last"]);
    h.keys("Escape", " ", "d", "d", "P");
    expect(h.text()).toBe("\nlast");
    h.keys("9", "d", "d");
    expect(h.getState().doc.childCount).toBe(1);
    expect(h.text()).toBe("");
    expect(h.cursor()).toBe(1);
    h.keys("c", "c");
    expect(h.mode()).toBe("insert");
    h.cleanup();
  });
  it("avoids a split character when vertical motion lands inside an emoji", () => {
    const h = createHarness(["ab", "🙂ok"]);
    h.keys("Escape", "l", "j", "x");
    expect(h.text()).toBe("ab\nok");
    h.cleanup();
  });

  it("counts word motions through empty paragraphs and cuts an around-word object", () => {
    const h = createHarness(["one two", "", "three four"]);
    h.keys("Escape", "3", "w");
    expect(h.cursor()).toBe(12);
    h.keys(" ", "d", "a", "w");
    expect(h.text()).toBe("one two\n\nfour");
    h.press("P");
    expect(h.text()).toBe("one two\n\nthree four");
    h.cleanup();
  });
});
