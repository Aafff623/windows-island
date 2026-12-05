import { useCallback, useRef, useState } from "react";
import { useTranslation } from "../../../i18n";
import type { MailMessage } from "./api";
import { markUnreadMailRead } from "./markAllRead";
import type { MailAccountsController } from "./useMailAccounts";

export function useMarkAllRead(email: string | null, accounts: MailAccountsController) {
  const [markingAll, setMarkingAll] = useState(false);
  const pending = useRef(false);
  const { markRead, setActionError } = accounts;
  const failedMessage = useTranslation().messages.markAllReadFailed;
  const markAllRead = useCallback(async (items: MailMessage[]) => {
    if (pending.current || !email) return;
    pending.current = true;
    setMarkingAll(true);
    try {
      const failed = await markUnreadMailRead(email, items, markRead);
      if (failed) setActionError(failedMessage);
    } finally {
      pending.current = false;
      setMarkingAll(false);
    }
  }, [email, markRead, setActionError, failedMessage]);
  return { markingAll, markAllRead };
}
