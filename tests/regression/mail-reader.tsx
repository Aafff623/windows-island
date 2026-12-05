// Open /tests/mail-reader.html?run=1 with pnpm dev. No real accounts or native actions are used.
import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import "../../src/styles/tokens.css";
import { emit } from "@tauri-apps/api/event";
import { useMail, type MailController, sanitizeMailHtml } from "../../src/features/messages/mail/MailPanel";
import type { MailContent, MailSnapshot } from "../../src/features/messages/mail/api";
import type { ChatMessage } from "../../src/features/ai/api";
import { useQQNotifications } from "../../src/features/messages/qq-notifications/QQNotifications";
import { useWeChatReminders } from "../../src/features/messages/wechat/WeChatReminders";
import { MessagesPanel, messagePanelHeight, type MessageView } from "../../src/features/messages/Messages";
import "../../src/windows/island/IslandApp.css";
import { MAIL_OTP_ENABLED } from "../../src/features/releaseFlags.ts";
import { useTuckPeek } from "../../src/windows/island/useTuckPeek";
import { hasIslandSelection } from "../../src/windows/island/useHoverFocus";
import { shouldPreventContextMenu } from "../../src/lib/contextMenu";
import { checkAllInbox } from "./mailAllInbox";
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const params = new URLSearchParams(location.search);
const state = params.get("state") ?? "qq";
const now = Date.now();
const wechatMessage = { id: "wechat-1", receivedAt: now - 120_000, contact: "项目群", body: "小林: 下午开会吗？" };
const keys = ["fly-island-qq-mail-settings", "fly-island-qq-mail-remote-images", "fly-island-qq-notifications-enabled", "fly-island-wechat-reminders-enabled", "fly-island-qq-notification-access-requested", "fly-island-mail-triage-provider", "fly-island-llm-providers", "fly-island-translation-settings"];
const original = keys.map(key => localStorage.getItem(key));
keys.forEach(key => localStorage.removeItem(key));
localStorage.setItem("fly-island-llm-providers", JSON.stringify({
  providers: [{ id: "test", name: "Mock", baseUrl: "https://llm.example", model: "fixture", requiresKey: false }],
  defaultProviderId: "test",
}));
const calls: { command: string; args: Record<string, unknown> }[] = [];
let revision = 0;
let canOpenChat = true;
let copyFails = false;
let mail: MailController;
let view: MessageView;
let setView: (source: MessageView) => void;
let readBehavior = async (id: string): Promise<MailContent> => ({ id, attachments: [], contentType: "text/plain", content: "你好，\n\n本周的开发工作已完成，请查看下面的安排：\n\n1. 周二完成消息界面验收。\n2. 周四讨论下个版本。\n3. 周五汇总反馈。\n\n谢谢。\n产品团队" });
let snapshot: MailSnapshot = {
  revision: ++revision, email: "demo@qq.com", configured: state !== "disconnected", enabled: true, syncing: false,
  status: state === "auth" ? "authRequired" : state === "disconnected" ? "disconnected" : "connected",
  unreadCount: state === "disconnected" ? null : state === "empty" ? 0 : 3, items: state === "empty" || state === "disconnected" ? [] : Array.from({ length: 12 }, (_, index) => ({
    id: `7:${20 - index}`, uid: 20 - index, sender: index === 0 ? "产品团队 <team@example.com>" : `协作团队 ${index}`,
    subject: index === 0 ? "项目周报与下周安排" : `工作进展 ${index}`, receivedAt: now - index * 60_000, unread: index < 3,
    otpCode: index === 1 ? "834921" : undefined,
  })), lastSyncedAt: now, error: state === "auth" ? "授权码已失效，请重新连接。" : null,
};

const gmailFixtures = ["one@gmail.com", "two@googlemail.com"].map((email, index): MailSnapshot => ({
  ...snapshot, email, revision: ++revision, configured: true, status: "connected", unreadCount: 1,
  items: [{ id: "7:20", uid: 20, sender: "Fixture", subject: `Gmail fixture ${index + 1}`, receivedAt: now - index * 1000, unread: true }],
}));
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  calls.push({ command, args });
  switch (command) {
    case "get_message_source_status": return ["wechat", "qq", "telegram", "dingtalk", "feishu", "wecom"]
      .map((source) => ({ source, running: source === "wechat" || source === "qq" }));
    case "copy_mail_otp": if (copyFails) throw new Error("Clipboard is busy"); return;
    case "get_qq_mail_state": return snapshot.configured || snapshot.status !== "disconnected" ? [snapshot] : [];
    case "read_qq_mail": return readBehavior(String(args.messageId));
    case "disconnect_qq_mail": snapshot = { ...snapshot, revision: ++revision, configured: false, enabled: false, status: "disconnected", items: [], unreadCount: null }; return snapshot;
    case "save_qq_mail_attachment": return "C:\\Users\\demo\\Downloads\\季度报告.pdf";
    case "mark_qq_mail_read": {
      const target = [snapshot, ...gmailFixtures].find((entry) => entry.email === args.email);
      if (!target) throw new Error("Unknown test mailbox");
      const updated = { ...target, revision: ++revision, unreadCount: Math.max(0, (target.unreadCount ?? 0) - 1), items: target.items.map(item => item.id === args.messageId ? { ...item, unread: false } : item) };
      if (target.email === snapshot.email) snapshot = updated;
      return updated;
    }
    case "set_qq_mail_enabled": snapshot = { ...snapshot, revision: ++revision, enabled: Boolean(args.enabled), status: args.enabled ? "connected" : "paused" }; return snapshot;
    case "request_qq_notification_access": return "allowed";
    case "open_wechat_conversation": return canOpenChat;
    case "set_qq_notifications_enabled": return { revision: ++revision, enabled: args.enabled, status: "listening", error: null, items: state === "empty" || state === "disconnected" ? [] : [{ id: "qq:1", title: "设计讨论组", body: "新版界面已准备好，方便时看一下。", createdAt: now - 30_000 }] };
    case "set_wechat_reminders_enabled": return {
      revision: ++revision, enabled: args.enabled, status: !args.enabled ? "disabled" : state === "wechatError" ? "error" : "listening",
      pending: Boolean(args.enabled) && state !== "empty" && state !== "disconnected",
      lastAttentionAt: !args.enabled || state === "empty" || state === "disconnected" ? null : wechatMessage.receivedAt,
      error: args.enabled && state === "wechatError" ? "微信提醒连接失败，正在重试。" : null,
      previewEnabled: state === "wechatPreview", previewStatus: state === "wechatPreview" ? "ready" : "off", hideMinimizedTaskbar: false,
      messages: state === "wechatPreview" && args.enabled ? [wechatMessage] : [],
    };
    default: return null;
  }
}, { shouldMockEvents: true });
function Fixture() {
  // The real island observes every press/release, even outside a peek.
  useTuckPeek(false, () => {});
  mail = useMail(true);
  const qqNotifications = useQQNotifications(false);
  const wechatReminders = useWeChatReminders(false);
  [view, setView] = useState<MessageView>(["reader", "html", "loading", "error", "auth", "mail", "disconnected"].includes(state) ? "qqMail" : ["wechat", "wechatError", "wechatPreview"].includes(state) ? "wechat" : "qq");
  const height = messagePanelHeight(view, mail.wantsTallPanel);
  return <section className="message-fixture" data-tone={params.get("tone") === "light" ? "light" : "dark"} style={{ height }}><header className="fixture-heading">fly-island<span>消息</span></header><div className="message-panel"><MessagesPanel source={view} enabledSources={{ qq: true, wechat: true, qqMail: true }} onSourceChange={next => { mail.closeReader(); setView(next); }} onOpenMailSettings={() => calls.push({ command: "open_mail_settings", args: {} })} qqMail={mail} qqNotifications={qqNotifications} wechatReminders={wechatReminders} /></div></section>;
}
const root = createRoot(document.getElementById("fixture")!);
const messages: string[] = [];
function check(condition: unknown, label: string) { if (!condition) throw new Error(label); messages.push(`PASS ${label}`); }
const button = (label: string) => {
  const result = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter(item => item.getAttribute("aria-label") === label || item.textContent === label);
  if (result.length !== 1) throw new Error(`Expected one button ${label}, got ${result.length}`);
  return result[0];
};
const click = async (label: string) => { await act(async () => { button(label).click(); }); };
const checkSelection = async (selector: string) => {
  const element = document.querySelector<HTMLElement>(selector)!;
  await act(async () => { element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 })); });
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection()!;
  selection.removeAllRanges(); selection.addRange(range);
  const selected = selection.toString();
  const anchor = selection.anchorNode;
  await act(async () => { element.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 })); });
  check(selected && selection.toString() === selected && selection.anchorNode === anchor, `${selector} 松开鼠标重渲染后保留原节点和选区`);
  check(hasIslandSelection() && !shouldPreventContextMenu(element, Boolean(selection.toString())), `${selector} 选区保留键盘焦点和原生右键复制入口`);
  const opened = calls.filter(call => call.command === "plugin:opener|open_url").length;
  await act(async () => { element.querySelector<HTMLAnchorElement>("a[href]")?.click(); });
  check(calls.filter(call => call.command === "plugin:opener|open_url").length === opened, "有选区时点击链接不打开网页");
  selection.removeAllRanges();
};
const deferred = () => {
  let resolve!: (value: MailContent) => void;
  const promise = new Promise<MailContent>(done => { resolve = done; });
  return { promise, resolve };
};
try {
  await act(async () => { root.render(<StrictMode><Fixture /></StrictMode>); });
  if (params.get("run") === "1") {
    check(view! === "qq" && document.querySelectorAll('.message-sources button').length === 7
      && document.querySelector('.message-sources')?.textContent?.replace(/\d/g, "").startsWith("微信QQ邮箱"), "七个消息来源始终显示，微信、QQ、邮箱仍在前三位");
    const sourceTab = (source: MessageView) => document.querySelector<HTMLButtonElement>(`[data-message-source="${source}"]`)!;
    const fullSourceLabel = sourceTab("wecom").querySelector<HTMLElement>(".message-source-label")!;
    check(fullSourceLabel.scrollWidth <= fullSourceLabel.clientWidth && !sourceTab("wecom").hasAttribute("title"),
      "默认面板宽度完整显示企业微信名称");
    check(sourceTab("qq").tabIndex === 0 && sourceTab("qq").getAttribute("aria-pressed") === "true"
      && sourceTab("wechat").tabIndex === -1 && sourceTab("wechat").querySelector(".message-source-dot")
      && sourceTab("dingtalk").getAttribute("aria-description") === "应用未运行"
      && sourceTab("dingtalk").querySelector("img"), "选中、未运行与新提醒分别提供可辨识的状态");
    sourceTab("qq").focus();
    await act(async () => { sourceTab("qq").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    check(view! === "qqMail" && document.activeElement === sourceTab("qqMail"), "方向键切到邮箱并把焦点留在来源栏");
    await act(async () => { sourceTab("qqMail").dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })); });
    check(view! === "wechat" && document.activeElement === sourceTab("wechat"), "Home 切到队首并保留焦点");
    check(!document.querySelector('.wechat-reminder-card, .message-overview') && !document.querySelector('button[aria-label="消息总览"]'), "微信没有被抽成独立卡片或总览");
    check(document.querySelector<HTMLElement>('.message-fixture')?.style.height === "350px", "列表恢复截图中的固定面板高度");
    await click("微信提醒");
    const launch = document.querySelector<HTMLButtonElement>('.message-card__surface');
    check(view! === "wechat" && launch?.querySelector('.message-card__name')?.textContent === "微信" && launch.textContent?.includes("有新提醒") && launch.querySelector("time"),
      "微信普通提醒显示品牌、时间和提醒正文卡片");
    check(!document.querySelector('.qq-panel__header button[aria-label="打开微信"]') && document.querySelectorAll('.qq-panel__header .qq-panel__toolbar button').length === 2
      && document.querySelector('.qq-panel__toolbar > button[aria-label="全部已读并清空"]'),
      "微信标签顶栏是全部清空与接收开关，没有右上角的打开箭头");
    await act(async () => { launch!.click(); });
    check(calls.some(call => call.command === "open_wechat"), "点击微信图标调用已有的唤回命令");
    await click("接收微信提醒");
    check(document.querySelector('.qq-panel__empty')?.textContent?.includes("已暂停") && document.querySelector('button[aria-label="接收微信提醒"]')?.getAttribute("aria-checked") === "false", "暂停微信提醒后保持正确状态");
    await click("接收微信提醒");
    await act(async () => {
      await emit("wechat-reminder-changed", { snapshot: {
        revision: ++revision, enabled: true, status: "listening", pending: true,
        lastAttentionAt: wechatMessage.receivedAt, error: null,
        previewEnabled: true, previewStatus: "ready", hideMinimizedTaskbar: false, messages: [wechatMessage],
      }, windowVisible: true });
    });
    const preview = document.querySelector('[aria-label="微信消息摘要"] [role="listitem"]');
    check(preview?.querySelector("strong")?.textContent === wechatMessage.contact &&
      preview.querySelector("p")?.textContent === wechatMessage.body, "微信面板显示会话名、消息摘要和时间");
    check(preview?.querySelector('.message-card__body strong')?.textContent === "小林", "摘要可靠识别的发送者加粗");
    const checkCards = () => {
      const cards = Array.from(document.querySelectorAll<HTMLElement>('.message-card'));
      check(cards.length > 0 && cards.every(card => {
        const style = getComputedStyle(card);
        const body = card.querySelector<HTMLElement>('.message-card__body');
        return style.borderBottomWidth === "0px" && style.borderRadius === "14px" &&
          card.querySelector('.message-card__name')?.textContent && card.querySelector('time')?.textContent &&
          body && getComputedStyle(body).webkitLineClamp === "3";
      }), "QQ 与微信列表使用独立圆角卡片，无分割线，包含名字时间及三行截断正文");
    };
    checkCards();
    const cardName = preview!.querySelector<HTMLElement>('.message-card__name')!;
    const cardBody = preview!.querySelector<HTMLElement>('.message-card__body')!;
    const savedName = cardName.textContent;
    const savedBody = cardBody.textContent;
    const fixture = document.querySelector<HTMLElement>('.message-fixture')!;
    cardName.textContent = "Long contact name 联系人名字".repeat(12);
    cardBody.textContent = "LongBodyWithoutSpaces".repeat(80);
    fixture.style.width = "340px";
    const sourceStrip = document.querySelector<HTMLElement>(".message-sources")!;
    check(sourceStrip.scrollWidth <= sourceStrip.clientWidth
      && getComputedStyle(sourceTab("wechat").querySelector(".message-source-label")!).visibility === "visible"
      && getComputedStyle(sourceTab("qq").querySelector(".message-source-label")!).visibility === "hidden", "窄面板保留七个入口和选中的来源名称");
    for (const scale of [0.85, 1, 1.2]) {
      fixture.style.transform = `scale(${scale})`;
      const surface = preview!.querySelector<HTMLElement>('.message-card__surface')!;
      const time = preview!.querySelector<HTMLElement>('time')!;
      check(surface.scrollWidth <= surface.clientWidth && time.scrollWidth <= time.clientWidth &&
        cardName.scrollWidth > cardName.clientWidth && getComputedStyle(cardName).textOverflow === "ellipsis" &&
        cardBody.getBoundingClientRect().height <= 3 * 13 * 1.45 * scale + 1,
      `窄窗口 ${scale} 缩放时长联系人省略、时间完整、正文三行且无横向溢出`);
    }
    fixture.style.width = "";
    fixture.style.transform = "";
    cardName.textContent = savedName;
    cardBody.textContent = savedBody;
    await click("打开微信中的「项目群」会话");
    check(calls.some(call => call.command === "open_wechat_conversation" && call.args.messageId === wechatMessage.id),
      "点击摘要使用对应会话的消息 ID");
    canOpenChat = false;
    await click("打开微信中的「项目群」会话");
    check(document.querySelector(".qq-panel__error")?.textContent?.includes("未能定位该会话"), "会话无法定位时提示已打开微信");
    await click("QQ 通知");
    check(view! === "qq" && document.querySelector('[aria-label="QQ 最近通知"]'), "切回 QQ 显示自己的通知列表");
    checkCards();
    await click("邮箱");
    check(!calls.some(call => call.command === "copy_mail_otp"), "初次加载带验证码的旧列表不会自动复制");
    if (MAIL_OTP_ENABLED) {
      const otp = document.querySelector<HTMLButtonElement>(".qq-mail-item__otp .mail-otp-code")!;
      await act(async () => otp.click());
      check(calls.some(call => call.command === "copy_mail_otp" && call.args.code === "834921") && otp.dataset.copied === "true"
        && !mail!.selectedMail, "列表验证码点击即复制并显示对勾，不打开正文");
      copyFails = true;
      await act(async () => otp.click());
      check(document.querySelector(".qq-panel__error")?.textContent?.includes("验证码复制失败") && !otp.dataset.copied,
        "复制失败时就地反馈，不残留成功对勾");
      copyFails = false;
      await act(async () => otp.click());
      check(!document.querySelector(".qq-panel__error"), "手动重试成功后清除复制错误");
    } else {
      check(!document.querySelector(".mail-otp-code, .qq-mail-item__otp"), "旧快照含验证码时也不显示胶囊或额外空白");
    }
    const list = document.querySelector<HTMLDivElement>('.qq-mail-list')!;
    list.scrollTop = 120;
    list.dispatchEvent(new Event("scroll", { bubbles: true }));
    const scrollBefore = list.scrollTop;
    const pending = deferred();
    readBehavior = () => pending.promise;
    await click("阅读邮件：项目周报与下周安排，未读");
    check(view! === "qqMail" && mail!.reading && document.querySelector('[aria-label="邮件阅读"]'), "点击邮件在岛内打开阅读页并显示加载状态");
    check(!calls.some(call => call.command === "plugin:opener|open_url"), "点邮件不会打开浏览器");
    check(document.activeElement?.getAttribute("aria-label") === "邮件正文", "阅读页接收键盘焦点");
    await act(async () => { pending.resolve({ id: "7:20", attachments: [], contentType: "text/html", content: '<h2>下周安排</h2><p>保留正文</p><script>window.readerPwned=true</script><img src="https://tracking.example.com/pixel" onerror="alert(1)"><iframe src="https://tracking.example.com/"></iframe><form><input></form><style>body{display:none}</style><a href="javascript:alert(1)">危险链接</a><a href="https://example.com/report">查看周报</a><table><tr><td>会议</td><td>周二</td></tr></table>' }); await pending.promise; });
    const body = document.querySelector(".qq-mail-body")!;
    check(body.textContent?.includes("保留正文") && !body.querySelector("script,iframe,form,input,style,svg"), "HTML 正文保留排版并去除脚本和嵌入内容");
    const remoteImage = body.querySelector("img");
    check(remoteImage?.getAttribute("src") === "https://tracking.example.com/pixel" && remoteImage.getAttribute("referrerpolicy") === "no-referrer" && !remoteImage.hasAttribute("onerror"), "远程图片直接显示，但禁止外发 referrer 并剔除事件属性");
    const readerActions = document.querySelector(".qq-mail-reader__actions");
    check(!document.querySelector(".qq-mail-remote") && !document.querySelector('.qq-panel__header [aria-label="远程图片"]') && readerActions?.textContent?.includes("在网页打开"), "阅读页没有远程图片开关，右上动作在同一组里");
    check(!body.querySelector('a[href^="javascript"]'), "邮件不能执行危险链接");
    check(!Reflect.get(window, "readerPwned"), "邮件脚本没有执行");
    await checkSelection(".qq-mail-body");
    await checkSelection(".qq-mail-reader__subject");
    await checkSelection(".qq-mail-reader__meta > span");
    await act(async () => { body.querySelector<HTMLAnchorElement>('a[href="https://example.com/report"]')!.click(); });
    check(calls.some(call => call.command === "plugin:opener|open_url" && call.args.url === "https://example.com/report"), "正文中的网页链接通过系统浏览器打开");
    check(mail!.snapshot.unreadCount === 3 && mail!.snapshot.items[0].unread, "阅读保持未读状态和角标数量");
    await click("返回列表");
    check(view! === "qqMail" && !mail!.selectedMail && document.querySelector<HTMLDivElement>('.qq-mail-list')!.scrollTop === scrollBefore, "返回邮箱列表并保留滚动位置");
    check((document.activeElement as HTMLElement)?.dataset.mailId === "7:20", "返回列表时恢复原邮件的键盘焦点");

    await click("邮箱");
    readBehavior = async id => ({ id, attachments: [], contentType: "text/plain", content: '<img src=x onerror=alert(1)>\n纯文本邮件' });
    await click("阅读邮件：项目周报与下周安排，未读");
    check(document.querySelector(".qq-mail-body--text")?.textContent?.includes("<img") && !document.querySelector(".qq-mail-body img"), "纯文本邮件按文字显示，不解释为 HTML");
    await checkSelection(".qq-mail-body--text");
    await click("返回列表");
    check(view! === "qqMail", "从邮箱列表进入后返回邮箱列表");
    check((document.activeElement as HTMLElement)?.dataset.mailId === "7:20", "返回邮箱列表时恢复原邮件的键盘焦点");

    readBehavior = async () => { throw new Error("网络中断，请重试。"); };
    await click("阅读邮件：项目周报与下周安排，未读");
    check(document.querySelector('[role="alert"]')?.textContent?.includes("网络中断"), "正文失败保留标题和当前位置并允许重试");
    readBehavior = async id => ({ id, attachments: [], contentType: "text/plain", content: "恢复后的正文" });
    await click("重试");
    check(document.querySelector(".qq-mail-body")?.textContent === "恢复后的正文", "重试恢复正文");
    await click("返回列表");

    const stale = deferred();
    readBehavior = () => stale.promise;
    await click("阅读邮件：项目周报与下周安排，未读");
    await click("返回列表");
    readBehavior = async id => ({ id, attachments: [], contentType: "text/plain", content: "第二封正文" });
    await click("阅读邮件：工作进展 1，未读");
    if (MAIL_OTP_ENABLED) {
      const readerOtp = document.querySelector<HTMLButtonElement>(".qq-mail-reader .mail-otp-code")!;
      await act(async () => readerOtp.click());
      check(readerOtp.textContent?.includes("834921") && readerOtp.dataset.copied === "true", "阅读页顶部可复制验证码并显示对勾");
    } else {
      check(!document.querySelector(".qq-mail-reader .mail-otp-code"), "关闭时阅读页不显示验证码");
    }
    await act(async () => { stale.resolve({ id: "7:20", attachments: [], contentType: "text/plain", content: "过期的第一封正文" }); await stale.promise; });
    check(mail!.selectedMail?.id === "7:19" && mail!.content?.content === "第二封正文", "快速返回和切换后，旧请求不会覆盖当前邮件");

    await click("返回列表");
    readBehavior = async id => ({ id, attachments: [{ part: "2", name: "季度报告.pdf", size: 2_150_400, mime: "application/pdf" }], contentType: "text/plain", content: "第三封正文" });
    await click("阅读邮件：工作进展 2，未读");
    check(!calls.some(call => call.command === "mark_qq_mail_read"), "只是阅读不会把邮件标为已读");
    await click("标为已读");
    check(calls.some(call => call.command === "mark_qq_mail_read" && call.args.email === "demo@qq.com" && call.args.messageId === "7:18")
      && ![...document.querySelectorAll("button")].some(button => button.textContent === "标为已读")
      && mail!.snapshot.unreadCount === 2,
      "标为已读发给这封邮件所在的邮箱，之后按钮消失、未读数减一");
    const attachmentRow = document.querySelector(".qq-mail-attachment");
    check(document.querySelector(".qq-mail-attachments__title")?.textContent === "附件（1）"
      && attachmentRow?.textContent?.includes("季度报告.pdf") && attachmentRow.textContent.includes("2.1 MB"),
      "阅读页列出附件的名称和大小");
    await click("保存 · 季度报告.pdf");
    check(calls.some(call => call.command === "save_qq_mail_attachment" && call.args.email === "demo@qq.com" && call.args.messageId === "7:18" && call.args.part === "2")
      && document.querySelector('.qq-mail-attachment button')?.textContent === "已保存",
      "保存附件发给这封邮件的这个分段，完成后显示已保存");

    await click("返回列表");

    const arrival = { id: "7:21", uid: 21, sender: "财务组 <ap@example.com>", subject: "请今天确认付款 123456",
      receivedAt: Date.now(), unread: true };
    const promotion = { ...arrival, id: "7:22", uid: 22, subject: "【广告】周末促销" };
    const oldMail = { ...arrival, id: "7:10", uid: 10, subject: "上月通知", receivedAt: now - 30 * 86_400_000 };
    const replaceInbox = (items: MailSnapshot["items"], newestId: string | null = null) => act(async () => {
      snapshot = { ...snapshot, revision: ++revision, items, unreadCount: 1312 };
      await emit("qq-mail-changed", { snapshot, newestId, windowVisible: true });
    });
    await replaceInbox([promotion, arrival, oldMail], promotion.id);
    const mailRow = (id: string) => document.querySelector(`[data-mail-id="${id}"]`);
    check(mail!.recentUnreadTotal === 1 && !mailRow(oldMail.id) && !mailRow(promotion.id) && mailRow(arrival.id),
      "默认只显示近期邮件，角标排除旧信和推广，普通来信不弹提示");
    check(!mail!.preview && !calls.some(({ command }) => command === "start_ai_stream"), "默认仅本机分流，普通或广告新信不弹出");
    await click("推广与低优先级 · 1");
    check(mailRow(promotion.id), "展开后仍然能查看折叠的推广邮件");
    const rangeButton = document.querySelector<HTMLButtonElement>('.qq-mail-filters__ranges button')!;
    const rangeKey = (key: string) => act(async () => {
      rangeButton.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
    await act(async () => { rangeButton.focus(); });
    await rangeKey("Enter");
    await rangeKey("End");
    await rangeKey("Enter");
    check(mailRow(oldMail.id) && !mailRow(promotion.id),
      `切换时间范围可找更早的已同步邮件（${document.querySelector(".qq-mail-filters__ranges button")?.textContent}，旧邮件：${Boolean(mailRow(oldMail.id))}，推广：${Boolean(mailRow(promotion.id))}）`);
    await rangeKey("Enter");
    await rangeKey("ArrowUp");
    await rangeKey("Enter");
    await act(async () => { document.querySelector<HTMLElement>(".qq-mail-filters__triage summary")?.click(); });
    await click("开启 AI 分拣");
    const lastStream = () => calls.filter(({ command }) => command === "start_ai_stream").pop();
    const stream = lastStream();
    const input = (stream?.args.messages as ChatMessage[])?.[1].content ?? "";
    check(stream?.args.providerId === "test" && input.includes("[email]") && input.includes("[number]")
      && !/ap@example\.com|123456|上月通知|周末促销/.test(input) && !stream.args.options,
    "启用后只把近期未读的脱敏发件人和主题送给默认模型，禁止调用工具");
    const replyPriority = (requestId: unknown, value: string) => act(async () => {
      await emit("ai-stream", { type: "delta", requestId, seq: 1, channel: "content", text: value });
      await emit("ai-stream", { type: "done", requestId, finishReason: "stop", toolCalls: [] });
    });
    await replyPriority(stream?.args.requestId, '["important"]');
    check(mailRow(arrival.id)?.closest(".qq-mail-item--important") && mail!.preview === null,
      "启用时可高亮已有的重要邮件，但不会补弹旧提醒");
    const newMail = { ...arrival, id: "7:23", uid: 23, subject: "截止日期提前" };
    const newPromotion = { ...promotion, id: "7:24", uid: 24, subject: "【广告】夏季促销" };
    await replaceInbox([newPromotion, newMail, promotion, arrival, oldMail], newPromotion.id);
    const next = lastStream();
    check(next?.args.requestId !== stream?.args.requestId && mail!.preview === null, "同批更新会查找广告之前到达的重要候选");
    await replyPriority(next?.args.requestId, '["important"]');
    check(mail!.preview?.id === newMail.id && mailRow(newMail.id)?.closest(".qq-mail-item--important"), "AI 判为重要后高亮并从同批新邮件中发出提醒");
    await click("关闭 AI 分拣");
    check(!mail!.triage.active && !mailRow(newMail.id)?.closest(".qq-mail-item--important"), "关闭后停用模型分拣结果");

    const late = deferred();
    readBehavior = () => late.promise;
    await act(async () => { void mail!.readMail(mail!.snapshot.items[0]); });
    await act(async () => { snapshot = { ...snapshot, revision: ++revision, configured: false, status: "disconnected", enabled: false, items: [], unreadCount: null }; await emit("qq-mail-changed", { snapshot, newestId: null, windowVisible: true }); });
    await act(async () => { late.resolve({ id: "7:20", attachments: [], contentType: "text/plain", content: "断开后的敏感正文" }); await late.promise; });
    check(!mail!.selectedMail && !mail!.content && !document.body.textContent?.includes("断开后的敏感正文"), "断开连接后清空正文并忽略在途结果");
    const sanitized = sanitizeMailHtml('<svg><a href="javascript:alert(1)">x</a></svg><p style="background:url(https://tracking.example.com)">safe</p><img src="https://cdn.example.com/a.png" onerror="alert(1)" width="40"><table><tr><td colspan="2">x</td></tr></table><img src="cid:inline@example"><img src="data:image/png;base64,iVBORw0KGgo=">');
    check(!/style=|javascript:|<svg/i.test(sanitized), "清理器剔除脚本、SVG 与内联样式");
    check(/src="https:\/\/cdn\.example\.com\/a\.png"/.test(sanitized) && /referrerpolicy="no-referrer"/.test(sanitized), "远程图片直接显示并禁止外发 referrer");
    check(/width="40"/.test(sanitized) && /colspan="2"/.test(sanitized), "图片宽度和表格跨列属性保留");
    check(!/cid:|onerror/i.test(sanitized), "cid 引用和事件属性不会被保留");
    check(/src="data:image\/png;base64,iVBORw0KGgo="/.test(sanitized), "内嵌图片的 data URI 保留");
    const sized = sanitizeMailHtml('<img src="//cdn.example.com/icon.png" style="width: 24px; height:24.4px; position:fixed"><img src="http://cdn.example.com/b.png" style="width:100%">');
    check(/src="https:\/\/cdn\.example\.com\/icon\.png"/.test(sanitized + sized) && /width="24"/.test(sized) && /height="24"/.test(sized) && /width="100%"/.test(sized) && /src="http:\/\/cdn\.example\.com\/b\.png"/.test(sized) && !/style=|fixed/.test(sized),
      "内联样式里的图片宽高抄成属性，协议相对地址补成 https，http 图片保留");
    const tables = sanitizeMailHtml('<table><thead><tr><th>项目</th><th>进度</th></tr></thead><tbody><tr><td>前端</td><td>80%</td></tr></tbody></table><table><tr><td>图表</td></tr><tr><td>布局</td><td>格</td></tr></table>');
    check(tables.split('data-mail-table="data"').length === 2 && /<table data-mail-table="data">/.test(tables), "只有首行表头的数据表保留网格，图表与布局表不画灰格子");
    await checkAllInbox({ mail: mail!, getMail: () => mail!, snapshot, gmailFixtures, calls, setSnapshot: (next) => { snapshot = next; },
      nextRevision: () => ++revision, setReadBehavior: (next) => { readBehavior = next; }, check, click });
    document.documentElement.dataset.testResult = "passed";
  } else if (["reader", "html", "loading", "error"].includes(state)) {
    if (state === "loading") readBehavior = () => new Promise(() => {});
    if (state === "error") readBehavior = async () => { throw new Error("无法加载邮件正文，请检查网络并重试。"); };
    if (state === "html") readBehavior = async id => ({ id, attachments: [], contentType: "text/html", content: '<h2>下周工作安排</h2><p>你好，以下是本周确认的计划：</p><table><tr><th>时间</th><th>事项</th></tr><tr><td>周二 14:00</td><td>消息界面验收</td></tr><tr><td>周四 10:00</td><td>下一版本讨论</td></tr></table><p>完整细节见<a href="https://example.com/report">项目周报</a>。</p><blockquote>请在周三之前补充反馈，谢谢。</blockquote>' });
    await act(async () => { void mail!.readMail(mail!.snapshot.items[0]); });
  }
} catch (error) {
  document.documentElement.dataset.testResult = "failed";
  messages.push(`FAIL ${String(error)}`);
  console.error(error);
} finally {
  keys.forEach((key, index) => { if (original[index] === null) localStorage.removeItem(key); else localStorage.setItem(key, original[index]!); });
  document.getElementById("results")!.textContent = messages.length ? messages.join("\n") : "组件预览 · 模拟数据";
}
