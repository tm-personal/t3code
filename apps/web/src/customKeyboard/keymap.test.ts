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
  it("compiles every entry in DEFAULT_CUSTOM_KEYMAP cleanly", () => {
    const compiled = compileBindings(DEFAULT_CUSTOM_KEYMAP);
    expect(compiled.length).toBe(DEFAULT_CUSTOM_KEYMAP.length);
  });

  it("matches hyper+ chords across all four modifiers via physical key code", () => {
    const chord = parseChord("hyper+v")!;
    expect(chord).toEqual({
      key: "v",
      metaKey: true,
      ctrlKey: true,
      altKey: true,
      shiftKey: true,
      modKey: false,
    });

    const macHyperV = fakeEvent({
      key: "◊",
      code: "KeyV",
      metaKey: true,
      ctrlKey: true,
      altKey: true,
      shiftKey: true,
    });
    expect(matchesChord(macHyperV, chord, "MacIntel")).toBe(true);

    const missingCtrl = fakeEvent({
      key: "◊",
      code: "KeyV",
      metaKey: true,
      ctrlKey: false,
      altKey: true,
      shiftKey: true,
    });
    expect(matchesChord(missingCtrl, chord, "MacIntel")).toBe(false);
  });

  it("matches macOS Option+letter including dead keys like Option+i via event.code", () => {
    const optJ = parseChord("alt+j")!;
    const macAltJ = fakeEvent({ key: "∆", code: "KeyJ", altKey: true });
    expect(matchesChord(macAltJ, optJ, "MacIntel")).toBe(true);

    const optI = parseChord("alt+i")!;
    const macDeadOptI = fakeEvent({ key: "Dead", code: "KeyI", altKey: true });
    expect(matchesChord(macDeadOptI, optI, "MacIntel")).toBe(true);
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
});
