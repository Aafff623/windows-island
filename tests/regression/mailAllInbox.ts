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
  setRefreshBehavior: (refresh: (email: string) => Promise<MailSnapshot>) => void;
  check: (condition: unknown, label: string) => void;
  click: (label: string) => Promise<void>;
};

export async function checkAllInbox({ mail, getMail, snapshot, gmailFixtures, calls, setSnapshot, nextRevision, setReadBehavior, setRefreshBehavior, check, click }: Args) {
  await click("Gmail");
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
  check(gmailRow && document.querySelectorAll('[data-mail-id="7:20"]').length === 2, "两个 Gmail 账户的同 UID 邮件独立出现在 Gmail 全部收件箱");
  setReadBehavior(async id => ({ id, attachments: [], contentType: "text/plain", content: "Gmail fixture body" }));
  await act(async () => { gmailRow!.click(); });
  check(calls.filter(({ command }) => command === "read_qq_mail").pop()?.args.email === "two@googlemail.com", "正文请求发给当前行的邮箱");
  await click("标为已读");
  check(calls.filter(({ command }) => command === "mark_qq_mail_read").pop()?.args.email === "two@googlemail.com"
    && getMail().mailboxes.filter((mailbox) => mailbox.items[0]?.unread).length === 2, "只修改目标邮箱的未读状态");
  await click("返回列表");
  check(getMail().allSelected && (document.activeElement as HTMLElement)?.textContent?.includes("Gmail fixture 2"), "返回 Gmail 全部收件箱并恢复同 UID 邮件中的正确一行");
  const pending = new Map<string, { resolve: (snapshot: MailSnapshot) => void; reject: (reason: Error) => void }>();
  setRefreshBehavior(email => new Promise((resolve, reject) => { pending.set(email, { resolve, reject }); }));
  await act(async () => { document.querySelector<HTMLButtonElement>('.qq-panel__toolbar button[aria-label="刷新邮箱"]')!.click(); });
  check(pending.size === 2 && pending.has("one@gmail.com") && pending.has("two@googlemail.com") && !pending.has("demo@qq.com") && getMail().busy,
    "Gmail 全部视图只刷新自己的两个账号，不刷新 QQ 来源");
  await act(async () => { pending.get("one@gmail.com")!.reject(new Error("邮箱暂时不可用")); });
  check(getMail().busy && getMail().actionError?.includes("邮箱暂时不可用"), "一个 Gmail 账号失败时另一个仍在刷新");
  await act(async () => {
    pending.get("two@googlemail.com")!.resolve({ ...getMail().mailboxes.find(box => box.email === "two@googlemail.com")!, revision: nextRevision(), unreadCount: 4 });
    await Promise.resolve();
  });
  check(!getMail().busy && getMail().actionError?.includes("邮箱暂时不可用")
    && getMail().mailboxes.find(box => box.email === "two@googlemail.com")?.unreadCount === 4, "Gmail 部分失败时成功账号结果正常更新");
}
