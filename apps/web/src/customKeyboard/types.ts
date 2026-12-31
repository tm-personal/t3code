/**
 * Custom keyboard actions implemented in the client-only frontend fork.
 * Kept separate from key assignments (`keymap.ts`) so shortcuts can be
 * remapped freely without touching action logic or the VPS server.
 */
export type CustomKeyboardAction =
  // Direct focus (fixed layout — Sidebar, unified Conversation mode, Composer, Sidebar search)
  | "focus.sidebar"
  | "focus.conversation"
  | "focus.composer"
  | "focus.sidebarSearch"
  // High-throughput thread switching
  | "thread.next"
  | "thread.prev"
  | "thread.nextAttention"
  | "thread.prevAttention"
  | "thread.nextPinned"
  | "thread.prevPinned"
  | "thread.recentSwitch"
  | "thread.new"
  | "palette.newThreadInProject"
  // Direct thread triage (beyond stock Settle / Pin / Undo)
  | "thread.snoozeToggle"
  | "thread.archive"
  | "thread.rename"
  // Conversation scrolling & turns (works while staying in the composer)
  | "conversation.scrollHalfDown"
  | "conversation.scrollHalfUp"
  | "conversation.nextTurn"
  | "conversation.prevTurn"
  // Composer Vim mode & help overlay
  | "composer.vim.toggle"
  | "customKeyboard.toggleHelp";

export type CustomWhenScope =
  /** Runs everywhere except terminals, dialogs, command palette, or keybinding capture. */
  | "global"
  /** Runs only when focus is NOT inside a text input / editable composer / terminal. */
  | "nonEditable"
  /** Runs when focus is in the conversation OR inside the composer. */
  | "chat";

export interface CustomKeyBinding {
  /**
   * Single chord (e.g. "alt+j", "hyper+s", "mod+shift+z") or
   * space-separated 2-key sequence (e.g. "g g").
   */
  readonly keys: string;
  readonly action: CustomKeyboardAction;
  readonly when: CustomWhenScope;
  readonly description: string;
  readonly category: "Focus" | "Threads" | "Triage" | "Conversation" | "Composer & Help";
}
