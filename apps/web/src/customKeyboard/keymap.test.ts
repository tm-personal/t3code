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
  it("compiles every default binding cleanly", () => {
    const compiled = compileBindings(DEFAULT_CUSTOM_KEYMAP);
    expect(compiled).toHaveLength(DEFAULT_CUSTOM_KEYMAP.length);
  });

  it("matches macOS Option+letter via event.code even when event.key is an accented character", () => {
    const chord = parseChord("alt+j");
    expect(chord).not.toBeNull();
    // macOS Option+j emits key="∆" with code="KeyJ"
    const ev = fakeEvent({ key: "∆", code: "KeyJ", altKey: true });
    expect(matchesChord(ev, chord!, "MacIntel")).toBe(true);
  });

  it("matches mod as Cmd on macOS and Ctrl on Linux", () => {
    const chord = parseChord("mod+shift+z");
    expect(chord).not.toBeNull();
    expect(
      matchesChord(
        fakeEvent({ key: "Z", code: "KeyZ", metaKey: true, shiftKey: true }),
        chord!,
        "MacIntel",
      ),
    ).toBe(true);
    expect(
      matchesChord(
        fakeEvent({ key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true }),
        chord!,
        "Linux x86_64",
      ),
    ).toBe(true);
  });

  it("parses 2-key sequences", () => {
    const compiled = compileBindings([
      {
        keys: "g p",
        action: "sidebar.section.pinned",
        when: "nonEditable",
        description: "Pinned",
        category: "Threads & Sidebar",
      },
    ]);
    expect(compiled[0]?.sequence).toHaveLength(2);
    expect(compiled[0]?.sequence[0]?.key).toBe("g");
    expect(compiled[0]?.sequence[1]?.key).toBe("p");
  });

  it("gates scopes accurately", () => {
    const inComposer = {
      isEditable: true,
      inComposer: true,
      inConversation: false,
      inSidebar: false,
    };
    const inConversation = {
      isEditable: false,
      inComposer: false,
      inConversation: true,
      inSidebar: false,
    };
    expect(matchesWhenScope("nonEditable", inComposer)).toBe(false);
    expect(matchesWhenScope("chat", inComposer)).toBe(true);
    expect(matchesWhenScope("conversation", inComposer)).toBe(false);
    expect(matchesWhenScope("conversation", inConversation)).toBe(true);
  });
});
