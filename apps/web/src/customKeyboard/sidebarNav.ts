import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { isEditableFocused } from "../lib/editableFocus";
import { eventDocument } from "../lib/ownerWindow";
import { requestWorkspaceFocus } from "../lib/workspaceFocus";

export type SidebarRowTriageAction = "settle" | "pin" | "snooze" | "archive";

const SIDEBAR_AREA_SELECTOR = '[data-workspace-area="sidebar"]';

const pendingG = new WeakMap<Document, number>();
const DOUBLE_G_MS = 700;
const triageKeys = { s: "settle", p: "pin", z: "snooze", x: "archive" } as const;

function isVisibleElement(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if (el.closest('[hidden], [inert], [aria-hidden="true"], [data-state="collapsed"]')) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function focusElementCleanly(el: HTMLElement): boolean {
  el.scrollIntoView({ block: "nearest" });
  el.focus({ preventScroll: true });
  const active = el.ownerDocument.activeElement;
  return active === el || el.contains(active);
}

/** Focuses a specific workspace area directly, optionally ensuring the sidebar is open. */
export function focusWorkspaceAreaDirect(
  area: "sidebar" | "composer",
  options: {
    ensureSidebarOpen?: () => void;
    activeThreadKey?: string | null;
    doc?: Document;
  } = {},
): boolean {
  const doc = options.doc ?? document;
  if (area === "composer") {
    const editable = doc.querySelector<HTMLElement>(
      '[data-workspace-area="composer"] [contenteditable="true"]',
    );
    if (isVisibleElement(editable)) {
      return focusElementCleanly(editable);
    }
    requestWorkspaceFocus({ area: "composer" }, doc);
    return true;
  }

  options.ensureSidebarOpen?.();
  const tryFocusSidebar = () => {
    const sidebar = doc.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
    if (!isVisibleElement(sidebar)) {
      requestWorkspaceFocus({ area: "sidebar" }, doc);
      return;
    }
    if (options.activeThreadKey) {
      const activeRow = sidebar.querySelector<HTMLElement>(
        `[data-sidebar-row="${CSS.escape(options.activeThreadKey)}"]`,
      );
      if (isVisibleElement(activeRow)) {
        focusElementCleanly(activeRow);
        return;
      }
    }
    const firstRow = sidebar.querySelector<HTMLElement>("[data-sidebar-row]");
    if (isVisibleElement(firstRow)) {
      focusElementCleanly(firstRow);
      return;
    }
    requestWorkspaceFocus({ area: "sidebar" }, doc);
  };
  requestAnimationFrame(tryFocusSidebar);
  return true;
}

/** Opens the sidebar if collapsed and focuses the sidebar's thread filter input. */
export function focusSidebarSearchInput(
  ensureSidebarOpen?: () => void,
  doc: Document = document,
): boolean {
  ensureSidebarOpen?.();
  requestAnimationFrame(() => {
    const sidebar = doc.querySelector<HTMLElement>(SIDEBAR_AREA_SELECTOR);
    if (!sidebar) return;
    const input = sidebar.querySelector<HTMLInputElement>(
      'input[type="search"], input[role="combobox"], input[placeholder*="Filter"], input[placeholder*="Search"]',
    );
    if (isVisibleElement(input)) {
      input.focus();
      input.select();
    }
  });
  return true;
}

function dispatchKey(target: Element, key: string) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }),
  );
}

export function handleSidebarVimKey(
  event: KeyboardEvent,
  callbacks: {
    ensureSidebarOpen: () => void;
    focusComposer: () => void;
    onTriageThread: (ref: ScopedThreadRef, action: SidebarRowTriageAction) => void;
  },
): boolean {
  const doc = eventDocument(event);
  const deadline = pendingG.get(doc);
  pendingG.delete(doc);
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return false;
  const active = doc.activeElement;
  const sidebar = active?.closest(SIDEBAR_AREA_SELECTOR);
  if (!active || !sidebar || isEditableFocused(active)) return false;

  const key = event.key;
  switch (key) {
    case "j":
    case "k":
    case "h":
    case "l":
      dispatchKey(active, { j: "ArrowDown", k: "ArrowUp", h: "ArrowLeft", l: "ArrowRight" }[key]);
      break;
    case "g":
    case "G": {
      if (key === "g" && (deadline === undefined || event.timeStamp > deadline)) {
        pendingG.set(doc, event.timeStamp + DOUBLE_G_MS);
        break;
      }
      const rows = Array.from(sidebar.querySelectorAll<HTMLElement>("[data-sidebar-row]"));
      const target = key === "g" ? rows.find(isVisibleElement) : rows.findLast(isVisibleElement);
      if (target) focusElementCleanly(target);
      break;
    }
    case "/":
      focusSidebarSearchInput(callbacks.ensureSidebarOpen, doc);
      break;
    case "r":
    case "m": {
      const row = active.closest("[data-sidebar-row]");
      if (!row) return false;
      if (key === "r") {
        dispatchKey(row, "F2");
      } else {
        const rect = row.getBoundingClientRect();
        row.dispatchEvent(
          new PointerEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + Math.min(rect.width / 2, 120),
            clientY: rect.top + rect.height / 2,
            button: -1,
          }),
        );
      }
      break;
    }
    case "s":
    case "p":
    case "z":
    case "x": {
      const id = active.closest("[data-thread-item]")?.getAttribute("data-thread-item");
      const ref = id && parseScopedThreadKey(id);
      if (!ref) return false;
      callbacks.onTriageThread(ref, triageKeys[key]);
      break;
    }
    case "Escape":
      callbacks.focusComposer();
      break;
    default:
      return false;
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
}

/** Triggers inline rename (F2) on the active thread's sidebar row. */
export function triggerActiveThreadRename(
  activeThreadKey: string | null,
  ensureSidebarOpen?: () => void,
): boolean {
  if (!activeThreadKey) return false;
  ensureSidebarOpen?.();
  requestAnimationFrame(() => {
    const row = document.querySelector<HTMLElement>(
      `${SIDEBAR_AREA_SELECTOR} [data-sidebar-row="${CSS.escape(activeThreadKey)}"]`,
    );
    if (!isVisibleElement(row)) return;
    focusElementCleanly(row);
    dispatchKey(row, "F2");
  });
  return true;
}
