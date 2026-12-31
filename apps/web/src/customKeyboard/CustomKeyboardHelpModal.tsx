// oxlint-disable t3code/no-untranslated-copy -- personal custom frontend UI copy intentionally stays outside upstream i18n catalogs
import { Button } from "../components/ui/button";
import { loadActiveCustomKeymap } from "./keymap";
import type { CustomKeyboardAction } from "./types";

const modeShortcuts = [
  [
    "Conversation: caret nav, visual select, copy, exit to composer",
    "hjkl / wb / 0$ / gg G / v V / y / Esc i",
  ],
  ["Sidebar nav: move, collapse/expand, top/bottom, search, exit", "j k / h l / gg G / / / Esc"],
  ["Sidebar row triage: rename, settle, pin, snooze, archive, menu", "r / s / p / z / x / m"],
  ["Composer Vim: redo, cut-to-yank, move lines, select all", "U / Space+d / J K / Ctrl+a"],
] as const;

export function CustomKeyboardHelpModal({ onClose }: { onClose: () => void }) {
  const keymap = loadActiveCustomKeymap();
  const categories = Array.from(new Set(keymap.map((b) => b.category)));

  const groupedByCategory = categories.map((category) => {
    const byAction = new Map<CustomKeyboardAction, { description: string; keys: Array<string> }>();
    for (const b of keymap) {
      if (b.category !== category) continue;
      const existing = byAction.get(b.action);
      if (existing) {
        if (!existing.keys.includes(b.keys)) existing.keys.push(b.keys);
      } else {
        byAction.set(b.action, { description: b.description, keys: [b.keys] });
      }
    }
    return { category, rows: Array.from(byAction.entries()) };
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 className="text-sm font-semibold">Custom Keyboard Shortcuts</h2>
            <p className="text-xs text-muted-foreground">
              Press Esc to close · Edit apps/web/src/customKeyboard/keymap.ts to customize
            </p>
          </div>
          <Button size="compact" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="space-y-4">
          {groupedByCategory.map(({ category, rows }) => (
            <div key={category}>
              <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {category}
              </h3>
              <div className="divide-y divide-border/50 rounded-lg border border-border/60">
                {rows.map(([action, row]) => (
                  <div
                    key={action}
                    className="flex items-center justify-between gap-4 px-3 py-1.5 text-xs"
                  >
                    <span className="text-foreground">{row.description}</span>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      {row.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div>
            <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Inside Focused Modes (Bare Keys)
            </h3>
            <div className="divide-y divide-border/50 rounded-lg border border-border/60 text-xs">
              {modeShortcuts.map(([description, keys]) => (
                <div
                  key={description}
                  className="flex items-center justify-between gap-4 px-3 py-1.5"
                >
                  <span className="text-foreground">{description}</span>
                  <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                    {keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
