import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import "../../src/features/messages/MessageSourceHealth.css";
import "../../src/features/messages/mail/MailPanel.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { MailAccountTabs } from "../../src/features/messages/mail/MailAccountTabs";
import { MailTriageBar } from "../../src/features/messages/mail/MailTriageBar";
import type { MailSnapshot } from "../../src/features/messages/mail/api";
import { ALL_MAIL_ACCOUNTS } from "../../src/features/messages/mail/mailAccounts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
const addresses = ["1234567890@qq.com", "1298765490@qq.com", "alex@163.com", "test@gmail.com"];
const mailboxes: MailSnapshot[] = addresses.map((email, index) => ({
  email, revision: 1, configured: true, enabled: true, syncing: false, status: "connected",
  unreadCount: index, items: [], lastSyncedAt: Date.now(), error: null,
}));
const checks: string[] = [];
const check = (value: unknown, label: string) => {
  if (!value) throw new Error(label);
  checks.push(`PASS ${label}`);
};
const fixture = document.querySelector<HTMLElement>("#fixture")!;
const root = createRoot(fixture);
const selectedButton = () => fixture.querySelector<HTMLButtonElement>('.qq-mail-account[aria-pressed="true"]')!;
const inlineAccounts = () => fixture.querySelectorAll('.qq-mail-accounts__tabs > [aria-pressed]');
const details = () => fixture.querySelector<HTMLDetailsElement>(".qq-mail-accounts__more");
const status = () => fixture.querySelector(".qq-mail-accounts__status")!;
const paint = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
let lastSelected: string | null = null;

function Fixture() {
  const [selected, setSelected] = useState(mailboxes[0]);
  const [allSelected, setAllSelected] = useState(false);
  return <MailAccountTabs mailboxes={mailboxes} selected={allSelected ? { ...mailboxes[0], email: ALL_MAIL_ACCOUNTS } : selected}
    busy={false} allSelected={allSelected} allUnread={3} onSelectAll={() => { lastSelected = ALL_MAIL_ACCOUNTS; setAllSelected(true); }}
    onAdd={() => undefined} controls={
    <MailTriageBar range="week" onRange={() => undefined} triage={{
      active: false, pending: false, failed: false, providerLabel: null,
      priorityFor: () => "regular", toggle: () => undefined,
    }} />
  }
    unreadCount={(box) => box.unreadCount ?? 0} onSelect={(email) => {
      lastSelected = email;
      setAllSelected(false);
      setSelected(mailboxes.find((box) => box.email === email)!);
    }} />;
}

try {
  fixture.style.width = "1000px";
  await act(async () => root.render(<I18nProvider><Fixture /></I18nProvider>));
  await paint();
  const measured = () => ({
    inline: inlineAccounts().length, more: Boolean(details()), width: fixture.querySelector(".qq-mail-accounts__tabs")?.clientWidth,
    widths: [...fixture.querySelectorAll(".qq-mail-accounts__measure > span")].map((node) => (node as HTMLElement).offsetWidth),
  });
  check(inlineAccounts().length === 5 && !details(), `宽屏足够时全部视图和所有账号在同一行展示 ${JSON.stringify(measured())}`);
  check(Boolean(fixture.querySelector("img.message-brand-icon--qq-mail")) && Boolean(fixture.querySelector("img.message-brand-icon--gmail")),
    "QQ Mail and Gmail accounts use their own provider icons");
  const allTab = [...inlineAccounts()].find((button) => button.textContent?.includes("全部")) as HTMLButtonElement;
  await act(async () => allTab.click());
  check(lastSelected === ALL_MAIL_ACCOUNTS && selectedButton().textContent?.includes("全部"),
    "The all view is a real active tab with its own unread count");
  await act(async () => (inlineAccounts()[1] as HTMLButtonElement).click());
  check(selectedButton().textContent?.includes("12•••90@qq.com (1)") && status().textContent === "已连接今天已同步",
    "邮箱前缀打码，掩码冲突可区分，右侧显示真实连接和同步状态");
  fixture.style.width = "300px";
  await paint();
  const row = selectedButton().getBoundingClientRect();
  const info = status().getBoundingClientRect();
  const menu = details()!;
  const trigger = menu.querySelector("summary")!;
  const range = fixture.querySelector('[role="combobox"]')!.getBoundingClientRect();
  check(inlineAccounts().length < 4 && row.right < info.left && Math.abs((row.top + row.bottom) - (info.top + info.bottom)) < 2
    && Math.abs((row.top + row.bottom) - (range.top + range.bottom)) < 2
    && fixture.scrollWidth <= fixture.clientWidth && !menu.open,
  "300px 下账号与状态同行互不遮挡，溢出账号收进省略号");
  await act(async () => trigger.click());
  const choices = [...menu.querySelectorAll("button")];
  check(menu.open && choices.length + inlineAccounts().length === 5 && addresses.every((email) => !fixture.innerHTML.includes(email)),
    "折叠菜单列出每个溢出账号，正文、提示与可访问名称都不泄露完整地址");
  await act(async () => choices.find((button) => button.textContent?.includes("gmail.com"))!.click());
  await paint();
  check(lastSelected === addresses[3] && selectedButton().textContent?.includes("gmail.com") && !details()?.open,
    "下拉切换使用正确的账号，自动收起并把所选账号放回主行");
  fixture.style.width = "1000px";
  await paint();
  check(inlineAccounts().length === 5 && !details(), "放宽窗口后自动恢复全部视图和可见账号");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  checks.push(`FAIL ${String(error)}`);
  document.documentElement.dataset.testResult = "failed";
}
document.getElementById("results")!.textContent = checks.join("\n");
