import { act } from "react";
import { emit } from "@tauri-apps/api/event";
import type { MailController } from "../../src/features/messages/mail/MailPanel";
import type { MailContent, MailSnapshot } from "../../src/features/messages/mail/api";

type Args = {
  mail: MailController;
  getMail: () => MailController;
  snapshot: MailSnapshot;
  gmailFixtures: MailSnapshot[];
  calls: { command: string; args: Record<string, unknown> }[];
  setSnapshot: (snapshot: MailSnapshot) => void;
  nextRevision: () => number;
  setReadBehavior: (read: (id: string) => Promise<MailContent>) => void;
  check: (condition: unknown, label: string) => void;
  click: (label: string) => Promise<void>;
};

export async function checkAllInbox({ mail, getMail, snapshot, gmailFixtures, calls, setSnapshot, nextRevision, setReadBehavior, check, click }: Args) {
  await act(async () => {
    const qq = { ...snapshot, revision: nextRevision(), configured: true, enabled: true, status: "connected" as const,
      items: [{ ...gmailFixtures[0].items[0], subject: "QQ fixture" }], unreadCount: 1 };
    setSnapshot(qq);
    for (const mailbox of [qq, ...gmailFixtures]) {
      await emit("qq-mail-changed", { snapshot: { ...mailbox, revision: nextRevision() }, newestId: null, windowVisible: true });
    }
    mail.selectMailbox("__all__");
  });
  const gmailRow = [...document.querySelectorAll<HTMLButtonElement>("[data-mail-id]")].find((item) => item.textContent?.includes("Gmail fixture 2"));
  check(gmailRow && document.querySelectorAll('[data-mail-id="7:20"]').length === 3, "两 Gmail 与 QQ 的同 UID 邮件独立出现在全部收件箱");
  setReadBehavior(async id => ({ id, attachments: [], contentType: "text/plain", content: "Gmail fixture body" }));
  await act(async () => { gmailRow!.click(); });
  check(calls.filter(({ command }) => command === "read_qq_mail").pop()?.args.email === "two@googlemail.com", "正文请求发给当前行的邮箱");
  await click("标为已读");
  check(calls.filter(({ command }) => command === "mark_qq_mail_read").pop()?.args.email === "two@googlemail.com"
    && getMail().mailboxes.filter((mailbox) => mailbox.items[0]?.unread).length === 2, "只修改目标邮箱的未读状态");
  await click("返回列表");
  check(getMail().allSelected && (document.activeElement as HTMLElement)?.textContent?.includes("Gmail fixture 2"), "返回全部收件箱并恢复同 UID 邮件中的正确一行");
}
