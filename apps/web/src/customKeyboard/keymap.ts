// oxlint-disable t3code/no-untranslated-copy -- personal custom keymap descriptions intentionally stay outside upstream i18n catalogs
import { isMacPlatform } from "@t3tools/shared/keybindings";
import type { CustomKeyBinding, CustomKeyboardAction, CustomWhenScope } from "./types";

const CUSTOM_KEYMAP_STORAGE_KEY = "t3code_custom_keymap_overrides_v1";

/** Starter keymap (`mod` = Cmd on macOS, `alt` = Option, space-separated = 2-key sequence). */
export const DEFAULT_CUSTOM_KEYMAP: ReadonlyArray<CustomKeyBinding> = [
  {
    keys: "alt+1",
    action: "focus.sidebar",
    when: "global",
    description: "Focus Threads sidebar (opens if hidden)",
    category: "Focus",
  },
  {
    keys: "alt+2",
    action: "focus.conversation",
    when: "global",
    description: "Focus conversation transcript",
    category: "Focus",
  },
  {
    keys: "alt+3",
    action: "focus.composer",
    when: "global",
    description: "Focus composer prompt input",
    category: "Focus",
  },
  {
    keys: "alt+4",
    action: "focus.rightPanel",
    when: "global",
    description: "Focus right panel / diff / preview",
    category: "Focus",
  },
  {
    keys: "alt+5",
    action: "focus.terminal",
    when: "global",
    description: "Focus terminal drawer",
    category: "Focus",
  },
  {
    keys: "alt+/",
    action: "focus.sidebarSearch",
    when: "global",
    description: "Filter threads in sidebar",
    category: "Focus",
  },

  {
    keys: "alt+n",
    action: "thread.nextAttention",
    when: "global",
    description: "Jump to next thread needing attention (approval / input / unread)",
    category: "Threads & Sidebar",
  },
  {
    keys: "alt+shift+n",
    action: "thread.prevAttention",
    when: "global",
    description: "Jump to previous thread needing attention",
    category: "Threads & Sidebar",
  },
  {
    keys: "alt+w",
    action: "thread.nextWorking",
    when: "global",
    description: "Jump to next actively working thread",
    category: "Threads & Sidebar",
  },
  {
    keys: "alt+`",
    action: "thread.recentSwitch",
    when: "global",
    description: "Toggle between current and previous thread (like tmux last-window)",
    category: "Threads & Sidebar",
  },
  {
    keys: "alt+]",
    action: "sidebar.nextSection",
    when: "global",
    description: "Jump to next sidebar section",
    category: "Threads & Sidebar",
  },
  {
    keys: "alt+[",
    action: "sidebar.prevSection",
    when: "global",
    description: "Jump to previous sidebar section",
    category: "Threads & Sidebar",
  },
  {
    keys: "alt+shift+]",
    action: "sidebar.nextGroup",
    when: "global",
    description: "Jump to next thread group or project folder",
    category: "Threads & Sidebar",
  },
  {
    keys: "alt+shift+[",
    action: "sidebar.prevGroup",
    when: "global",
    description: "Jump to previous thread group or project folder",
    category: "Threads & Sidebar",
  },
  {
    keys: "g p",
    action: "sidebar.section.pinned",
    when: "nonEditable",
    description: "Jump to Pinned section",
    category: "Threads & Sidebar",
  },
  {
    keys: "g a",
    action: "sidebar.section.active",
    when: "nonEditable",
    description: "Jump to Active section",
    category: "Threads & Sidebar",
  },
  {
    keys: "g w",
    action: "sidebar.section.working",
    when: "nonEditable",
    description: "Jump to Working section",
    category: "Threads & Sidebar",
  },
  {
    keys: "g z",
    action: "sidebar.section.snoozed",
    when: "nonEditable",
    description: "Jump to Snoozed section",
    category: "Threads & Sidebar",
  },
  {
    keys: "g s",
    action: "sidebar.section.settled",
    when: "nonEditable",
    description: "Jump to Settled section",
    category: "Threads & Sidebar",
  },
  {
    keys: "alt+shift+o",
    action: "palette.newThreadInProject",
    when: "global",
    description: "Pick project for new thread",
    category: "Threads & Sidebar",
  },

  {
    keys: "alt+z",
    action: "thread.snooze",
    when: "global",
    description: "Snooze current thread (picker)",
    category: "Triage",
  },
  {
    keys: "alt+shift+z",
    action: "thread.unsnooze",
    when: "global",
    description: "Wake / unsnooze current thread",
    category: "Triage",
  },
  {
    keys: "alt+e",
    action: "thread.archive",
    when: "global",
    description: "Archive current thread",
    category: "Triage",
  },
  {
    keys: "alt+f",
    action: "thread.fork",
    when: "global",
    description: "Fork / new thread on current branch",
    category: "Triage",
  },
  {
    keys: "alt+m",
    action: "thread.moveProject",
    when: "global",
    description: "Move current thread to another project",
    category: "Triage",
  },
  {
    keys: "alt+g",
    action: "thread.group",
    when: "global",
    description: "Add / move current thread to a thread group",
    category: "Triage",
  },
  {
    keys: "alt+shift+g",
    action: "thread.ungroup",
    when: "global",
    description: "Remove current thread from its group",
    category: "Triage",
  },
  {
    keys: "alt+shift+u",
    action: "thread.markUnread",
    when: "global",
    description: "Mark current thread unread",
    category: "Triage",
  },
  {
    keys: "alt+r",
    action: "thread.rename",
    when: "global",
    description: "Rename current thread",
    category: "Triage",
  },

  {
    keys: "alt+d",
    action: "conversation.scrollHalfDown",
    when: "chat",
    description: "Scroll conversation half-page down (works from composer too)",
    category: "Conversation",
  },
  {
    keys: "alt+u",
    action: "conversation.scrollHalfUp",
    when: "chat",
    description: "Scroll conversation half-page up (works from composer too)",
    category: "Conversation",
  },
  {
    keys: "ctrl+d",
    action: "conversation.scrollHalfDown",
    when: "nonEditable",
    description: "Scroll conversation half-page down",
    category: "Conversation",
  },
  {
    keys: "ctrl+u",
    action: "conversation.scrollHalfUp",
    when: "nonEditable",
    description: "Scroll conversation half-page up",
    category: "Conversation",
  },
  {
    keys: "j",
    action: "conversation.scrollLineDown",
    when: "conversation",
    description: "Scroll conversation down",
    category: "Conversation",
  },
  {
    keys: "k",
    action: "conversation.scrollLineUp",
    when: "conversation",
    description: "Scroll conversation up",
    category: "Conversation",
  },
  {
    keys: "g g",
    action: "conversation.scrollTop",
    when: "conversation",
    description: "Scroll to top of conversation",
    category: "Conversation",
  },
  {
    keys: "shift+g",
    action: "conversation.scrollBottom",
    when: "conversation",
    description: "Scroll to bottom of conversation",
    category: "Conversation",
  },
  {
    keys: "alt+j",
    action: "conversation.nextTurn",
    when: "chat",
    description: "Jump to next message turn (works from composer too)",
    category: "Conversation",
  },
  {
    keys: "alt+k",
    action: "conversation.prevTurn",
    when: "chat",
    description: "Jump to previous message turn (works from composer too)",
    category: "Conversation",
  },

  {
    keys: "alt+v",
    action: "composer.vim.toggle",
    when: "global",
    description: "Toggle composer Vim mode on/off",
    category: "Composer & Help",
  },
  {
    keys: "alt+shift+/",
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

const CODE_TO_KEY: Readonly<Record<string, string>> = {
  Backquote: "`",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Equal: "=",
  Minus: "-",
  Period: ".",
  Quote: "'",
  Semicolon: ";",
  Slash: "/",
};

function normalizeChordKey(token: string): string {
  const lower = token.toLowerCase();
  if (lower === "space") return " ";
  if (lower === "esc") return "escape";
  return lower;
}

export function parseChord(raw: string): ParsedChord | null {
  const parts = raw
    .trim()
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  let key: string | null = null;
  let metaKey = false;
  let ctrlKey = false;
  let shiftKey = false;
  let altKey = false;
  let modKey = false;

  for (const part of parts) {
    switch (part) {
      case "cmd":
      case "meta":
        metaKey = true;
        break;
      case "ctrl":
      case "control":
        ctrlKey = true;
        break;
      case "shift":
        shiftKey = true;
        break;
      case "alt":
      case "opt":
      case "option":
        altKey = true;
        break;
      case "mod":
        modKey = true;
        break;
      default:
        if (key !== null) return null;
        key = normalizeChordKey(part);
        break;
    }
  }

  if (key === null) return null;
  return { key, metaKey, ctrlKey, shiftKey, altKey, modKey };
}

export function compileBindings(
  bindings: ReadonlyArray<CustomKeyBinding>,
): ReadonlyArray<CompiledBinding> {
  const compiled: Array<CompiledBinding> = [];
  for (const binding of bindings) {
    const tokens = binding.keys.trim().split(/\s+/).filter(Boolean);
    const sequence: Array<ParsedChord> = [];
    let valid = tokens.length > 0;
    for (const token of tokens) {
      const chord = parseChord(token);
      if (!chord) {
        valid = false;
        break;
      }
      sequence.push(chord);
    }
    if (valid) {
      compiled.push({ binding, sequence });
    }
  }
  return compiled;
}

/**
 * Matches a KeyboardEvent against a ParsedChord.
 * On macOS, Option+letter produces accented characters in event.key (e.g. Option+j -> "∆"),
 * so we resolve physical KeyA..KeyZ and Digit0..Digit9 from event.code as well!
 */
export function matchesChord(event: KeyboardEvent, chord: ParsedChord, platform: string): boolean {
  const isMac = isMacPlatform(platform);
  const expectedMeta = chord.metaKey || (chord.modKey && isMac);
  const expectedCtrl = chord.ctrlKey || (chord.modKey && !isMac);
  if (
    event.metaKey !== expectedMeta ||
    event.ctrlKey !== expectedCtrl ||
    event.shiftKey !== chord.shiftKey ||
    event.altKey !== chord.altKey
  ) {
    return false;
  }

  const eventKeys = new Set<string>();
  eventKeys.add(event.key.toLowerCase());
  const letter = event.code.match(/^Key([A-Z])$/)?.[1];
  if (letter) eventKeys.add(letter.toLowerCase());
  const digit = event.code.match(/^Digit([0-9])$/)?.[1];
  if (digit) eventKeys.add(digit);
  const mappedCode = CODE_TO_KEY[event.code];
  if (mappedCode) eventKeys.add(mappedCode);

  return eventKeys.has(chord.key);
}

/**
 * Loads the active keymap, merging any optional overrides saved in localStorage
 * under `t3code_custom_keymap_overrides_v1` (map of CustomKeyboardAction -> keys string | null).
 */
export function loadActiveCustomKeymap(): ReadonlyArray<CustomKeyBinding> {
  try {
    const raw = window.localStorage.getItem(CUSTOM_KEYMAP_STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOM_KEYMAP;
    const overrides = JSON.parse(raw) as Partial<Record<CustomKeyboardAction, string | null>>;
    const result: Array<CustomKeyBinding> = [];
    for (const entry of DEFAULT_CUSTOM_KEYMAP) {
      if (Object.prototype.hasOwnProperty.call(overrides, entry.action)) {
        const override = overrides[entry.action];
        if (typeof override === "string" && override.trim().length > 0) {
          result.push({ ...entry, keys: override.trim() });
        }
        // null or empty disables the default binding
      } else {
        result.push(entry);
      }
    }
    return result;
  } catch {
    return DEFAULT_CUSTOM_KEYMAP;
  }
}

export interface ScopeSnapshot {
  readonly isEditable: boolean;
  readonly inComposer: boolean;
  readonly inConversation: boolean;
  readonly inSidebar: boolean;
}

export function matchesWhenScope(scope: CustomWhenScope, snap: ScopeSnapshot): boolean {
  switch (scope) {
    case "global":
      return true;
    case "nonEditable":
      return !snap.isEditable;
    case "conversation":
      return snap.inConversation && !snap.isEditable;
    case "sidebar":
      return snap.inSidebar && !snap.isEditable;
    case "chat":
      return snap.inConversation || snap.inComposer;
  }
}
