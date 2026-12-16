/**
 * Custom keyboard actions implemented in the client-only frontend fork.
 * Kept separate from key assignments (`keymap.ts`) so shortcuts can be
 * remapped freely without touching action logic or the VPS server.
 */
export type CustomKeyboardAction =
  // Direct workspace focus (replaces F6 cycling)
  | "focus.sidebar"
  | "focus.composer"
  | "focus.conversation"
  | "focus.rightPanel"
  | "focus.terminal"
  | "focus.sidebarSearch"
  // High-throughput thread & sidebar navigation
  | "thread.nextAttention"
  | "thread.prevAttention"
  | "thread.nextWorking"
  | "thread.recentSwitch"
  | "sidebar.nextSection"
  | "sidebar.prevSection"
  | "sidebar.nextGroup"
  | "sidebar.prevGroup"
  | "sidebar.section.pinned"
  | "sidebar.section.active"
  | "sidebar.section.working"
  | "sidebar.section.snoozed"
  | "sidebar.section.settled"
  // Missing thread triage actions on the active thread
  | "thread.snooze"
  | "thread.snoozeQuick"
  | "thread.unsnooze"
  | "thread.archive"
  | "thread.fork"
  | "thread.moveProject"
  | "thread.group"
  | "thread.ungroup"
  | "thread.markUnread"
  | "thread.rename"
  // Conversation scrolling & turn jumping (works from composer OR conversation)
  | "conversation.scrollHalfDown"
  | "conversation.scrollHalfUp"
  | "conversation.scrollLineDown"
  | "conversation.scrollLineUp"
  | "conversation.scrollTop"
  | "conversation.scrollBottom"
  | "conversation.nextTurn"
  | "conversation.prevTurn"
  // Palette & project entry points
  | "palette.newThreadInProject"
  // Composer Vim mode & help overlay
  | "composer.vim.toggle"
  | "customKeyboard.toggleHelp";

export type CustomWhenScope =
  /** Runs everywhere except terminals, dialogs, command palette, or keybinding capture. */
  | "global"
  /** Runs only when focus is NOT inside a text input / editable composer / terminal. */
  | "nonEditable"
  /** Runs only when focus is inside the conversation timeline area. */
  | "conversation"
  /** Runs only when focus is inside the Threads sidebar (not its search input). */
  | "sidebar"
  /** Runs when focus is in the conversation OR inside the composer (for scroll/turn keys). */
  | "chat";

export interface CustomKeyBinding {
  /**
   * Single chord (e.g. "alt+j", "ctrl+d", "mod+shift+z") or
   * space-separated 2-key sequence (e.g. "g p", "g g").
   */
  readonly keys: string;
  readonly action: CustomKeyboardAction;
  readonly when: CustomWhenScope;
  readonly description: string;
  readonly category: "Focus" | "Threads & Sidebar" | "Triage" | "Conversation" | "Composer & Help";
}
