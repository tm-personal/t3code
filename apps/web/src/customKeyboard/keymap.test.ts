import { describe, expect, it } from "vite-plus/test";
import {
  compileBindings,
  DEFAULT_CUSTOM_KEYMAP,
  matchesChord,
  matchesWhenScope,
  parseChord,
} from "./keymap";

function fakeEvent(partial: Partial<KeyboardEvent>): KeyboardEvent {
  return {
    key: "",
    code: "",
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...partial,
  } as KeyboardEvent;
}

describe("customKeyboard keymap", () => {
  it("compiles every entry in DEFAULT_CUSTOM_KEYMAP cleanly with no Hyper bindings", () => {
    const compiled = compileBindings(DEFAULT_CUSTOM_KEYMAP);
    expect(compiled.length).toBe(DEFAULT_CUSTOM_KEYMAP.length);
    for (const entry of DEFAULT_CUSTOM_KEYMAP) {
      expect(entry.keys.toLowerCase()).not.toContain("hyper");
    }
  });

  it("matches ctrl+alt home-row combos on macOS via physical key code", () => {
    const chord = parseChord("ctrl+alt+s")!;
    expect(chord).toEqual({
      key: "s",
      metaKey: false,
      ctrlKey: true,
      altKey: true,
      shiftKey: false,
      modKey: false,
    });

    const macCtrlOptS = fakeEvent({
      key: "ß",
      code: "KeyS",
      ctrlKey: true,
      altKey: true,
    });
    expect(matchesChord(macCtrlOptS, chord, "MacIntel")).toBe(true);

    const optOnlyS = fakeEvent({
      key: "ß",
      code: "KeyS",
      ctrlKey: false,
      altKey: true,
    });
    expect(matchesChord(optOnlyS, chord, "MacIntel")).toBe(false);
  });

  it("matches macOS Option+letter including dead keys like Option+i via event.code", () => {
    const optJ = parseChord("alt+j")!;
    const macAltJ = fakeEvent({ key: "∆", code: "KeyJ", altKey: true });
    expect(matchesChord(macAltJ, optJ, "MacIntel")).toBe(true);

    const optI = parseChord("alt+i")!;
    const macDeadOptI = fakeEvent({ key: "Dead", code: "KeyI", altKey: true });
    expect(matchesChord(macDeadOptI, optI, "MacIntel")).toBe(true);

    const optShiftI = parseChord("alt+shift+i")!;
    const macOptShiftI = fakeEvent({ key: "ˆ", code: "KeyI", altKey: true, shiftKey: true });
    expect(matchesChord(macOptShiftI, optShiftI, "MacIntel")).toBe(true);
  });

  it("maps mod to metaKey on macOS and ctrlKey on Linux/Windows", () => {
    const chord = parseChord("mod+shift+z")!;
    expect(
      matchesChord(fakeEvent({ key: "Z", metaKey: true, shiftKey: true }), chord, "MacIntel"),
    ).toBe(true);
    expect(
      matchesChord(fakeEvent({ key: "Z", ctrlKey: true, shiftKey: true }), chord, "Linux x86_64"),
    ).toBe(true);
    expect(
      matchesChord(fakeEvent({ key: "Z", ctrlKey: true, shiftKey: true }), chord, "MacIntel"),
    ).toBe(false);
  });

  it("evaluates when scopes accurately", () => {
    expect(
      matchesWhenScope("nonEditable", {
        isEditable: true,
        inComposer: true,
        inConversation: false,
      }),
    ).toBe(false);
    expect(
      matchesWhenScope("chat", {
        isEditable: true,
        inComposer: true,
        inConversation: false,
      }),
    ).toBe(true);
    expect(
      matchesWhenScope("chat", {
        isEditable: false,
        inComposer: false,
        inConversation: false,
      }),
    ).toBe(false);
  });

  it("keeps plain, pinned and attention thread chords distinct for both directions", () => {
    const bindings = compileBindings(DEFAULT_CUSTOM_KEYMAP);
    for (const [code, direction] of [
      ["KeyI", "next"],
      ["KeyO", "prev"],
    ] as const) {
      const match = (modifiers: Partial<KeyboardEvent>) => {
        const event = fakeEvent({ key: "Dead", code, altKey: true, ...modifiers });
        return bindings
          .filter(({ chord }) => matchesChord(event, chord, "MacIntel"))
          .map(({ binding }) => binding.action);
      };
      expect(match({})).toEqual([`thread.${direction}`]);
      expect(match({ shiftKey: true })).toEqual([`thread.${direction}Pinned`]);
      expect(match({ ctrlKey: true })).toEqual([`thread.${direction}Attention`]);
      expect(match({ ctrlKey: true, shiftKey: true })).toEqual([]);
    }
  });

  it("rejects sequence overrides without intercepting bare g", () => {
    const bindings = ["g g", "ctrl+k ctrl+i", "alt + f"].map((keys) => ({
      ...DEFAULT_CUSTOM_KEYMAP[0]!,
      keys,
    }));
    expect(compileBindings(bindings).map(({ chord }) => chord.key)).toEqual(["f"]);
  });
});
