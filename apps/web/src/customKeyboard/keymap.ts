// oxlint-disable t3code/no-untranslated-copy -- personal custom keymap descriptions intentionally stay outside upstream i18n catalogs
import { isMacPlatform } from "@t3tools/shared/keybindings";
import type { CustomKeyBinding, CustomKeyboardAction, CustomWhenScope } from "./types";

const CUSTOM_KEYMAP_STORAGE_KEY = "t3code_custom_keymap_overrides_v1";

/** Glove80 home-row-mod keymap (Hyper kept free for OS; `alt` = Option, `ctrl+alt` = adjacent home-row pair). */
export const DEFAULT_CUSTOM_KEYMAP: ReadonlyArray<CustomKeyBinding> = [
  {
    keys: "alt+s",
    action: "focus.sidebar",
    when: "global",
    description: "Focus Threads sidebar (hjkl/gg/G///r/s/p/z/x/m/Esc inside)",
    category: "Focus",
  },
  {
    keys: "alt+d",
    action: "focus.conversation",
    when: "global",
    description: "Focus conversation (caret nav, v/V visual select, y copy, Esc/i exit)",
    category: "Focus",
  },
  {
    keys: "alt+v",
    action: "focus.conversation",
    when: "global",
    description: "Focus conversation (caret nav, v/V visual select, y copy, Esc/i exit)",
    category: "Focus",
  },
  {
    keys: "alt+f",
    action: "focus.composer",
    when: "global",
    description: "Focus composer prompt input",
    category: "Focus",
  },
  {
    keys: "alt+c",
    action: "focus.composer",
    when: "global",
    description: "Focus composer prompt input",
    category: "Focus",
  },
  {
    keys: "ctrl+alt+f",
    action: "focus.sidebarSearch",
    when: "global",
    description: "Filter threads in sidebar",
    category: "Focus",
  },
  {
    keys: "alt+e",
    action: "focus.sidebarSearch",
    when: "global",
    description: "Filter threads in sidebar",
    category: "Focus",
  },

  {
    keys: "alt+i",
    action: "thread.next",
    when: "global",
    description: "Next thread in sidebar order",
    category: "Threads",
  },
  {
    keys: "alt+o",
    action: "thread.prev",
    when: "global",
    description: "Previous thread in sidebar order",
    category: "Threads",
  },
  {
    keys: "ctrl+alt+i",
    action: "thread.nextAttention",
    when: "global",
    description: "Next thread needing attention (approval / input / failure / plan / unread)",
    category: "Threads",
  },
  {
    keys: "ctrl+i",
    action: "thread.nextAttention",
    when: "global",
    description: "Next thread needing attention (approval / input / failure / plan / unread)",
    category: "Threads",
  },
  {
    keys: "ctrl+alt+o",
    action: "thread.prevAttention",
    when: "global",
    description: "Previous thread needing attention",
    category: "Threads",
  },
  {
    keys: "ctrl+o",
    action: "thread.prevAttention",
    when: "global",
    description: "Previous thread needing attention",
    category: "Threads",
  },
  {
    keys: "alt+shift+i",
    action: "thread.nextPinned",
    when: "global",
    description: "Next pinned thread",
    category: "Threads",
  },
  {
    keys: "alt+shift+o",
    action: "thread.prevPinned",
    when: "global",
    description: "Previous pinned thread",
    category: "Threads",
  },
  {
    keys: "alt+u",
    action: "thread.recentSwitch",
    when: "global",
    description: "Toggle between current and previous thread",
    category: "Threads",
  },
  {
    keys: "ctrl+alt+b",
    action: "thread.recentSwitch",
    when: "global",
    description: "Toggle between current and previous thread",
    category: "Threads",
  },
  {
    keys: "alt+a",
    action: "thread.new",
    when: "global",
    description: "New thread in current/default project",
    category: "Threads",
  },
  {
    keys: "ctrl+alt+a",
    action: "palette.newThreadInProject",
    when: "global",
    description: "Pick project for new thread",
    category: "Threads",
  },

  {
    keys: "alt+r",
    action: "thread.rename",
    when: "global",
    description: "Rename current thread",
    category: "Triage",
  },
  {
    keys: "ctrl+alt+s",
    action: "thread.snoozeToggle",
    when: "global",
    description: "Snooze current thread (or wake if already snoozed)",
    category: "Triage",
  },
  {
    keys: "ctrl+alt+z",
    action: "thread.snoozeToggle",
    when: "global",
    description: "Snooze current thread (or wake if already snoozed)",
    category: "Triage",
  },
  {
    keys: "ctrl+alt+d",
    action: "thread.archive",
    when: "global",
    description: "Archive current thread",
    category: "Triage",
  },
  {
    keys: "ctrl+alt+x",
    action: "thread.archive",
    when: "global",
    description: "Archive current thread",
    category: "Triage",
  },

  {
    keys: "alt+j",
    action: "conversation.scrollHalfDown",
    when: "chat",
    description: "Scroll conversation half-page down (works from composer)",
    category: "Conversation",
  },
  {
    keys: "alt+k",
    action: "conversation.scrollHalfUp",
    when: "chat",
    description: "Scroll conversation half-page up (works from composer)",
    category: "Conversation",
  },
  {
    keys: "ctrl+alt+j",
    action: "conversation.nextTurn",
    when: "chat",
    description: "Jump to next message turn (works from composer)",
    category: "Conversation",
  },
  {
    keys: "ctrl+j",
    action: "conversation.nextTurn",
    when: "chat",
    description: "Jump to next message turn (works from composer)",
    category: "Conversation",
  },
  {
    keys: "ctrl+alt+k",
    action: "conversation.prevTurn",
    when: "chat",
    description: "Jump to previous message turn (works from composer)",
    category: "Conversation",
  },
  {
    keys: "ctrl+k",
    action: "conversation.prevTurn",
    when: "chat",
    description: "Jump to previous message turn (works from composer)",
    category: "Conversation",
  },

  {
    keys: "ctrl+alt+v",
    action: "composer.vim.toggle",
    when: "global",
    description: "Toggle composer Vim mode on/off",
    category: "Composer & Help",
  },
  {
    keys: "ctrl+alt+h",
    action: "customKeyboard.toggleHelp",
    when: "global",
    description: "Show / hide custom keyboard shortcuts cheat sheet",
    category: "Composer & Help",
  },
];

export interface ParsedChord {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly modKey: boolean;
}

export interface CompiledBinding {
  readonly binding: CustomKeyBinding;
  readonly sequence: ReadonlyArray<ParsedChord>;
}

const KEY_ALIASES: Record<string, string> = {
  esc: "escape",
  return: "enter",
  space: " ",
  spacebar: " ",
  up: "arrowup",
  down: "arrowdown",
  left: "arrowleft",
  right: "arrowright",
  bs: "backspace",
  del: "delete",
  slash: "/",
  question: "?",
  backtick: "`",
  plus: "+",
};

export function parseChord(raw: string): ParsedChord | null {
  const tokens = raw
    .trim()
    .toLowerCase()
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;

  let metaKey = false;
  let ctrlKey = false;
  let shiftKey = false;
  let altKey = false;
  let modKey = false;
  let key: string | null = null;

  for (const token of tokens) {
    if (token === "hyper") {
      metaKey = true;
      ctrlKey = true;
      altKey = true;
      shiftKey = true;
    } else if (token === "mod") modKey = true;
    else if (token === "cmd" || token === "meta" || token === "super") metaKey = true;
    else if (token === "ctrl" || token === "control") ctrlKey = true;
    else if (token === "shift") shiftKey = true;
    else if (token === "alt" || token === "opt" || token === "option") altKey = true;
    else {
      if (key !== null) return null;
      key = KEY_ALIASES[token] ?? token;
    }
  }

  if (!key) return null;
  return { key, metaKey, ctrlKey, shiftKey, altKey, modKey };
}

export function compileBindings(
  bindings: ReadonlyArray<CustomKeyBinding>,
): ReadonlyArray<CompiledBinding> {
  const compiled: CompiledBinding[] = [];
  for (const binding of bindings) {
    const parts = binding.keys.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0 || parts.length > 2) continue;
    const sequence: ParsedChord[] = [];
    let valid = true;
    for (const part of parts) {
      const parsed = parseChord(part);
      if (!parsed) {
        valid = false;
        break;
      }
      sequence.push(parsed);
    }
    if (valid) compiled.push({ binding, sequence });
  }
  return compiled;
}

const CODE_TO_BASE_KEY: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

function eventBaseKey(event: KeyboardEvent): string {
  // On macOS, Option chords emit composed glyphs or "Dead" in event.key, so match physical code first.
  if (event.altKey && event.code) {
    if (event.code.startsWith("Key") && event.code.length === 4) {
      return event.code.slice(3).toLowerCase();
    }
    if (event.code.startsWith("Digit") && event.code.length === 6) {
      return event.code.slice(5);
    }
    const mapped = CODE_TO_BASE_KEY[event.code];
    if (mapped) return mapped;
  }
  return event.key.toLowerCase();
}

export function matchesChord(
  event: KeyboardEvent,
  chord: ParsedChord,
  platform: string = typeof navigator !== "undefined" ? navigator.platform : "MacIntel",
): boolean {
  const isMac = isMacPlatform(platform);
  const wantMeta = chord.metaKey || (chord.modKey && isMac);
  const wantCtrl = chord.ctrlKey || (chord.modKey && !isMac);

  if (event.metaKey !== wantMeta) return false;
  if (event.ctrlKey !== wantCtrl) return false;
  if (event.altKey !== chord.altKey) return false;
  if (event.shiftKey !== chord.shiftKey) return false;

  return eventBaseKey(event) === chord.key;
}

export interface ScopeSnapshot {
  readonly isEditable: boolean;
  readonly inComposer: boolean;
  readonly inConversation: boolean;
}

export function matchesWhenScope(when: CustomWhenScope, scope: ScopeSnapshot): boolean {
  switch (when) {
    case "global":
      return true;
    case "nonEditable":
      return !scope.isEditable;
    case "chat":
      return scope.inConversation || scope.inComposer;
  }
}

/** Loads DEFAULT_CUSTOM_KEYMAP with optional JSON overrides in localStorage. */
export function loadActiveCustomKeymap(): ReadonlyArray<CustomKeyBinding> {
  try {
    const raw = window.localStorage.getItem(CUSTOM_KEYMAP_STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOM_KEYMAP;
    const parsed = JSON.parse(raw) as Record<string, string | null>;
    if (!parsed || typeof parsed !== "object") return DEFAULT_CUSTOM_KEYMAP;

    return DEFAULT_CUSTOM_KEYMAP.flatMap((entry) => {
      if (!(entry.action in parsed)) return [entry];
      const override = parsed[entry.action as CustomKeyboardAction];
      if (override === null || override === "") return [];
      if (typeof override === "string") return [{ ...entry, keys: override }];
      return [entry];
    });
  } catch {
    return DEFAULT_CUSTOM_KEYMAP;
  }
}
