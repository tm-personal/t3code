import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import { requestCustomSnooze } from "../components/customSnoozeDialogStore";
import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { useClientSettings } from "../hooks/useSettings";
import { useThreadActions } from "../hooks/useThreadActions";
import { m } from "../i18n/messages";
import { readLocalApi } from "../localApi";
import { snoozeAndAdvance } from "../settleAndAdvance";
import { readThreadShell } from "../state/entities";
import { readEnvironmentScope } from "../state/session";
import { threadTriagePermitted } from "../state/use-orchestration-command";
import type { SidebarRowTriageAction } from "./sidebarNav";

function reportFailure(title: string, result: AtomCommandResult<unknown, unknown>) {
  if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description:
        thrownErrorMessage(squashAtomCommandFailure(result), m) ?? m(msg("An error occurred.")),
    }),
  );
}

export function useKeyboardTriage() {
  const actions = useThreadActions();
  const confirmArchive = useClientSettings((s) => s.confirmThreadArchive);

  return async (
    ref: ScopedThreadRef,
    action: SidebarRowTriageAction,
    source: "active" | "sidebar",
  ) => {
    const thread = readThreadShell(ref);
    if (!thread) return;
    const permitted =
      action === "snooze" || action === "settle"
        ? threadTriagePermitted(ref.environmentId)
        : readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope);
    if (!permitted) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Thread action unavailable")),
          description: m(msg("This connection cannot change threads.")),
        }),
      );
      return;
    }
    switch (action) {
      case "settle":
        if (thread.settledAt !== null)
          reportFailure(m(msg("Failed to un-settle thread")), await actions.unsettleThread(ref));
        else reportFailure(m(msg("Failed to settle thread")), await actions.settleThread(ref));
        return;
      case "pin":
        if (thread.pinnedAt !== null)
          reportFailure(m(msg("Failed to unpin thread")), await actions.confirmAndUnpinThread(ref));
        else reportFailure(m(msg("Failed to pin thread")), await actions.pinThread(ref));
        return;
      case "snooze": {
        if (effectiveSnoozed(thread, { now: new Date().toISOString() })) {
          reportFailure(m(msg("Failed to wake thread")), await actions.unsnoozeThread(ref));
          return;
        }
        const choice = await requestCustomSnooze();
        if (!choice || (source === "active" && snoozeAndAdvance(ref, choice))) return;
        reportFailure(
          m(msg("Failed to snooze thread")),
          await actions.snoozeThread(ref, choice.snoozedUntil),
        );
        return;
      }
      case "archive": {
        if (confirmArchive) {
          const api = readLocalApi();
          if (!api) return;
          const confirmed = await settlePromise(() =>
            api.dialogs.confirm(m(msg`Archive thread "${{ title: thread.title }}"?`)),
          );
          if (confirmed._tag === "Failure" || !confirmed.value) return;
        }
        let archived = false;
        const result = await actions.archiveThread(ref, {
          onArchived: () => {
            archived = true;
          },
        });
        reportFailure(
          archived
            ? m(msg("Thread archived, but navigation failed"))
            : m(msg("Failed to archive thread")),
          result,
        );
        return;
      }
    }
  };
}
