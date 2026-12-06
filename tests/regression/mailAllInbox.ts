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
  await act(async () => {
    const paused = { ...gmailFixtures[1], revision: nextRevision(), enabled: false, status: "paused" };
    await emit("qq-mail-changed", { snapshot: paused, newestId: null, windowVisible: true });
  });
  const pending = new Map<string, { resolve: (snapshot: MailSnapshot) => void; reject: (reason: Error) => void }>();
  setRefreshBehavior(email => new Promise((resolve, reject) => { pending.set(email, { resolve, reject }); }));
  let result: Promise<boolean>;
  await act(async () => { result = getMail().refresh(); });
  check(pending.size === 2 && pending.has("demo@qq.com") && pending.has("one@gmail.com") && getMail().busy,
    "全部视图并发刷新两个已启用的账号，跳过暂停账号");
  await act(async () => { pending.get("one@gmail.com")!.reject(new Error("邮箱暂时不可用")); });
  check(getMail().busy && getMail().actionError?.includes("邮箱暂时不可用"), "一个邮箱失败时，其他刷新仍在进行");
  await act(async () => {
    pending.get("demo@qq.com")!.resolve({ ...getMail().mailboxes.find(box => box.email === "demo@qq.com")!, revision: nextRevision(), unreadCount: 4 });
    check(await result! === false, "部分失败时整批返回失败");
  });
  check(!getMail().busy && getMail().actionError?.includes("邮箱暂时不可用")
    && getMail().mailboxes.find(box => box.email === "demo@qq.com")?.unreadCount === 4, "成功结果正常更新，另一账号的失败仍可见");
}
