// pnpm dev, then open /tests/regression/settings.html. Without ?test=1 the page is for visual QA:
// ?page=<category> opens that page, ?locale=en switches the language.
// ?test=1 runs the checks below; resize the viewport to 580px wide to cover the narrowest window.
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/tokens.css";
import "../../src/styles/fonts.css";
import "../../src/styles/base.css";
import { SettingsWindow } from "../../src/windows/settings/SettingsWindow";
import { settingsCategoryFor } from "../../src/windows/settings/categories";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { commands, mailCalls, REPLY_MARKER, replyMarkerCalls } from "./settingsMocks";
import { checkAppearance, prepareColorRegression } from "./settingsAppearance";
import { checkGeneralControls } from "./settingsGeneral";
import { checkGroups } from "./settingsGroups";
import { checkTodoRotation } from "./settingsTodoRotation";
import { checkTodoFileSync } from "./settingsTodoFileSync";
import { checkMessagePreview } from "./settingsMessagePreview";
import { RECOMMENDATION_KEY } from "../../src/features/onboarding/recommendedStorage";
const query = new URLSearchParams(location.search);
const automated = query.has("test");
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: automated });
const original = new Map(Object.entries(localStorage).filter(([key]) => key.startsWith("fly-island-")));
const restore = () => {
  for (const key of Object.keys(localStorage).filter(key => key.startsWith("fly-island-"))) {
    if (!original.has(key)) localStorage.removeItem(key);
  }
  for (const [key, value] of original) localStorage.setItem(key, value);
};
window.addEventListener("beforeunload", restore);

const locale = query.get("locale") === "en" ? "en" : "zh-CN";
localStorage.setItem(LOCALE_STORAGE_KEY, locale);
// The checks below expect a customized look plus a General page choice that a reset must keep.
if (automated) localStorage.setItem("fly-island-settings", JSON.stringify({ opacity: 60, carryOverIncompleteTodos: false, autoTuck: true }));
else localStorage.removeItem("fly-island-settings");
if (automated) prepareColorRegression();
localStorage.setItem("fly-island-save-directory", "");
localStorage.removeItem("fly-island-todo-file-sync");
localStorage.setItem("fly-island-qq-notification-access-requested", "true");
// Other pages in the same run leave their own agent settings behind; start from the defaults.
localStorage.removeItem("fly-island-agent-approval");
localStorage.removeItem("fly-island-agent-sounds");
localStorage.removeItem("fly-island-detached-settings");
localStorage.removeItem("fly-island-music-shortcuts");
// The player order as the old Music page saved it.
localStorage.setItem("fly-island-music-sources", JSON.stringify([{ id: "Spotify.exe", label: "Spotify" }, { id: "QQMusic", label: "QQ音乐" }]));

const root = createRoot(document.getElementById("root")!);
const mount = () => root.render(<StrictMode><I18nProvider><SettingsWindow /></I18nProvider></StrictMode>);
const messages: string[] = [];
const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
  messages.push(`PASS ${message}`);
};
const element = <T extends HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};
const click = async (selector: string) => {
  const target = element<HTMLButtonElement>(selector);
  await act(async () => { target.click(); });
};
/** Types into a controlled input the way a user would, so React sees the change. */
const type = async (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
};
const openPage = (category: string) => click(`.settings-sidebar__item[data-category='${category}']`);
const categories = () =>
  [...document.querySelectorAll<HTMLElement>(".settings-sidebar__item[data-category]")].map(item => item.dataset.category!);

if (!automated) {
  mount();
  // Old names of merged pages (qq, wechat, mail) open the page they became.
  const page = settingsCategoryFor(query.get("page") ?? "");
  const openRequestedPage = () => {
    const item = document.querySelector<HTMLButtonElement>(`.settings-sidebar__item[data-category='${page}']`);
    if (!item) {
      setTimeout(openRequestedPage, 20);
      return;
    }
    item.click();
  };
  if (page) openRequestedPage();
} else {
  try {
    await act(async () => { mount(); });
    check(categories().length > 0, "The sidebar lists the settings pages");

    for (const category of categories()) {
      await openPage(category);
      const item = element(`.settings-sidebar__item[data-category='${category}']`);
      const panel = element(".editor-panel");
      check(item.getAttribute("aria-current") === "page", `${category}: the sidebar marks the open page`);
      check(element(".settings-page__title").textContent === item.textContent, `${category}: the page title matches the sidebar`);
      check(panel.querySelector(".settings-group, .settings-section, .plugin-market"), `${category}: the page has content`);
      check(panel.scrollWidth <= panel.clientWidth, `${category}: nothing overflows horizontally`);
      check(!panel.querySelector("input[type=number]"), `${category}: no native number inputs`);
      // Settings stay short: a handful of rows per page (Messages lists mailboxes, so it is left out).
      const rowCount = panel.querySelectorAll(".settings-row").length;
      // Agents 11 -> 13: the WorkBuddy session source and its sign-in row (2026-11-13 老板要求 WorkBuddy 会话来源).
      // Appearance: 9 -> 12 on 2026-11-13 for island font size (+1) and notch auto-width/height (+2).
      // 12 -> 13: 2026-11-13 老板要求的颜色预设行 (+1); auto-width initially hides the manual width row.
      // General 11 -> 14: the three independent keep-visible switches requested 2026-11-13.
      // Appearance +1: optional top-edge curves (2026-11-13); the size row is hidden by default.
      // Appearance 14 -> 16: the colour scheme and the material the owner asked for on 2026-11-14
      // (the glass strength row shows only with a glass).
      await checkGroups(category, panel, check);
      if (category === "todos") {
        await checkTodoRotation(panel, check);
        await checkTodoFileSync(panel, check);
      }
      // Appearance 16 -> 19: the page text colour row and the whole-look presets (empty state + name row); 24 -> 28: idle text, pending display, auto min/max.
      // General: v3.2.6 adds Ctrl + wheel and game mode's "still show notifications"; appearance +3 open and collapsed corners; clipboard +1 storage folder.
      // 2026-11-19: the tucked look (+1) moves from general (16 -> 15) to appearance (22 -> 23). 2026-11-26: agents 13 -> 15, sort and grouping left the island header.
      const maxRows = category === "agents" ? 18 : category === "general" ? 20 : category === "appearance" ? 28
        : category === "todos" ? 16 : category === "network" ? 16 : 8;
      if (category === "clipboard") check([...panel.querySelectorAll("label")].some((label) =>
        label.textContent === "悬停时预览完整内容" && label.control?.matches('[role="switch"]:not(:checked)')),
      "Clipboard hover preview defaults off in settings");
      if (category === "appearance") {
        localStorage.removeItem(RECOMMENDATION_KEY);
        const opener = [...panel.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "灵动岛推荐配置")!;
        opener.focus();
        await act(async () => opener.click());
        const recommendation = element<HTMLDialogElement>(".recommended-appearance");
        check(recommendation.open && recommendation.getBoundingClientRect().width <= 352
          && recommendation.getBoundingClientRect().height < 275, "推荐卡紧凑，预览和操作无需滚动");
        await click('.recommended-appearance__choices button[aria-pressed="false"]');
        check(!localStorage.getItem(RECOMMENDATION_KEY), "在当前和推荐之间切换预览不保存决定");
        await act(async () => {
          recommendation.dispatchEvent(new Event("cancel", { cancelable: true, bubbles: true }));
          await navigator.locks.request(RECOMMENDATION_KEY, () => {});
        });
        check(!recommendation.isConnected, "取消后关闭推荐卡");
        check(document.activeElement === opener, "关闭推荐卡后恢复入口焦点");
        check(JSON.parse(localStorage.getItem(RECOMMENDATION_KEY)!).choice === "skipped", "取消后记住保留当前配置");
        const row = [...panel.querySelectorAll<HTMLElement>(".settings-row")].find((item) => item.textContent?.includes("贴边圆角"))!;
        const toggle = row.querySelector<HTMLInputElement>("[role='switch']")!;
        const size = () => [...panel.querySelectorAll<HTMLElement>(".settings-row")].find((item) => item.textContent?.includes("圆角大小"));
        check(!toggle.checked && !size(), "Top edge curves default off with size hidden");
        await act(async () => toggle.click());
        check(size()?.classList.contains("settings-row--indent") && size()?.querySelector<HTMLInputElement>("input[type=range]")?.value === "10", "Curves reveal an indented size slider at 10px");
        const slider = size()!.querySelector<HTMLInputElement>("input[type=range]")!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "16");
          slider.dispatchEvent(new Event("input", { bubbles: true }));
        });
        check(JSON.parse(localStorage.getItem("fly-island-settings")!).topEdgeShoulderSize === 16
          && JSON.parse(localStorage.getItem("fly-island-panel-preview")!).mode === "collapsed", "Dragging curves saves each step and previews the attached collapsed shape");
        await act(async () => toggle.click());
        check(!size(), "Disabling curves hides the slider again");
      }
      if (category === "general") await checkGeneralControls(panel, check, type);
      if (category === "messages") {
        await checkMessagePreview(panel, check);
        const notice = panel.querySelector(".messages-settings__wechat-risk");
        const toggle = notice?.closest(".settings-row")?.querySelector<HTMLInputElement>("input[role=switch]");
        check(notice?.textContent?.includes("账号限制") && toggle?.checked === false,
          "WeChat's account risk is visible before previews are enabled");
      }
      check(category === "messages" || rowCount <= maxRows, `${category}: the page keeps to a handful of rows (${rowCount})`);
    }
    check(settingsCategoryFor("sounds") === "agents" && settingsCategoryFor("agentAlerts") === "agents" && settingsCategoryFor("agentApprovals") === "agents"
      && settingsCategoryFor("shelf") === "todos" && settingsCategoryFor("weather") === "general", "Old names of merged pages open the page they became");
    await checkAppearance(check);
    const materialButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>(".editor-panel button")].find((button) => button.textContent === label);
    const strengthRow = () => [...document.querySelectorAll(".settings-row")].some((row) => row.textContent?.includes("玻璃强度"));
    check(!document.querySelector(".island-preview__island--glass") && materialButton("经典") && materialButton("磨砂玻璃") && !strengthRow(),
      "The material defaults to classic with both glasses offered, and no glass strength row");
    await act(async () => materialButton("液态玻璃")!.click());
    check(document.querySelector(".island-preview__island--liquidGlass") && strengthRow(), "Liquid glass draws on the preview and shows the glass strength");
    await act(async () => materialButton("经典")!.click());
    check(document.querySelectorAll("[title]").length === 0, "No hover tooltips anywhere in Settings");

    await openPage("general");
    const generalTitles = [...document.querySelectorAll<HTMLElement>(".editor-panel .settings-row__title")].map((title) => title.textContent);
    check(generalTitles.includes("展开方式") && generalTitles.includes("闲置时贴边隐藏") && !generalTitles.includes("鼠标移到隐藏的岛上") && !generalTitles.includes("显示在"),
      "General keeps opening and tucking; hover timings, the monitor and game mode are gone");
    const detachedRow = [...document.querySelectorAll<HTMLElement>(".settings-row")].find((row) => row.querySelector(".settings-row__title")?.textContent === "独立设置窗口");
    const detachedSwitch = detachedRow?.querySelector<HTMLInputElement>("[role='switch']");
    check(detachedSwitch?.checked && !commands.includes("dock_settings_window"), "Settings start in a separate window by default");
    await act(async () => { detachedSwitch!.click(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    check(localStorage.getItem("fly-island-detached-settings") === "false" && commands.includes("dock_settings_window"),
      "Switching it off from the window moves settings back into the island");
    await act(async () => { detachedSwitch!.click(); });
    check(localStorage.getItem("fly-island-detached-settings") === "true" && detachedSwitch!.checked,
      "Choosing the separate window is saved on its own");
    const lockRow = [...document.querySelectorAll<HTMLElement>(".settings-row")].find((row) => row.querySelector(".settings-row__title")?.textContent === "锁定小岛位置");
    const lockSwitch = lockRow?.querySelector<HTMLInputElement>("[role='switch']");
    check(lockSwitch && !lockSwitch.checked, "The island position is unlocked by default");
    await act(async () => { lockSwitch!.click(); });
    await openPage("appearance");
    await openPage("general");
    check((JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}") as { positionLocked?: boolean }).positionLocked === true
      && [...document.querySelectorAll<HTMLElement>(".settings-row")].find((row) => row.textContent?.includes("锁定小岛位置"))?.querySelector<HTMLInputElement>("[role='switch']")?.checked,
      "Locking the position is saved and stays on after changing pages");

    const agentPolls = () => commands.filter(command => command === "get_agent_status").length;
    const pollsAway = agentPolls();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1_200)); });
    check(agentPolls() === pollsAway, "Agent status is not polled while its page is closed");

    await act(async () => {
      localStorage.setItem("fly-island-settings-focus", JSON.stringify({ section: "savePath", requestedAt: Date.now() }));
      window.dispatchEvent(new StorageEvent("storage", { key: "fly-island-settings-focus", newValue: "x", storageArea: localStorage }));
    });
    check(element(".settings-sidebar__item[data-category='todos']").getAttribute("aria-current") === "page", "A save path request from the island opens the todos page");
    check(document.querySelector(".editor-panel .save-path-panel--attention"), "A save path request from the island highlights the save path");
    await click(".save-path-panel .settings-link-button");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1_500)); });
    check(document.querySelector(".save-path-panel .save-path-saved"), "The saved confirmation stays long enough to notice");

    await openPage("messages");
    const rows = () => [...document.querySelectorAll<HTMLElement>(".mail-settings__account")];
    check(rows().length === 2 && rows()[0].textContent?.includes("d•••@qq.com")
      && rows().every((row) => !/demo@qq\.com|louis@163\.com/.test(row.outerHTML)), "The mail page lists every mailbox with masked labels and actions");
    const rowButton = (row: number, text: string) => [...rows()[row].querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes(text));
    await act(async () => { rowButton(1, "重新授权")!.click(); });
    const formEmail = () => element<HTMLInputElement>(".mail-settings__form input[type='email']");
    const fixedAccount = element<HTMLInputElement>(".mail-settings__form input[type='text']");
    check(fixedAccount.value === "lo•••is@163.com" && fixedAccount.disabled
      && document.querySelectorAll(".mail-settings__form input").length === 2
      && !document.body.textContent?.includes("louis@163.com"), "Re-authorizing keeps the address masked and hides the server field");
    await act(async () => { [...document.querySelectorAll<HTMLButtonElement>(".mail-settings__form button")].find((button) => button.textContent === "取消")!.click(); });
    await act(async () => { rowButton(0, "断开")!.click(); });
    check(!mailCalls.some((call) => call.command === "disconnect_qq_mail") && document.querySelector(".mail-settings__confirm"), "The first disconnect click only asks for confirmation");
    await act(async () => { rowButton(0, "确认断开")!.click(); });
    check(mailCalls.some((call) => call.command === "disconnect_qq_mail" && call.args.email === "demo@qq.com") && rows().length === 1,
      "Confirming disconnects and removes the mailbox");
    await type(formEmail(), "new@example.edu.cn");
    await type(element<HTMLInputElement>(".mail-settings__form input[type='password']"), "code");
    await type(element<HTMLInputElement>(".mail-settings__form input[type='text']"), "imap.example.edu.cn");
    await act(async () => { element<HTMLButtonElement>(".mail-settings__form button[type='submit']").click(); });
    check(mailCalls.some((call) => call.command === "connect_qq_mail" && call.args.host === "imap.example.edu.cn") && rows().length === 2,
      "Adding a mailbox sends the typed server and lists it");
    const saved = JSON.parse(localStorage.getItem("fly-island-qq-mail-settings") ?? "{}") as { accounts?: { email: string; host: string }[] };
    check(saved.accounts?.some((account) => account.email === "new@example.edu.cn" && account.host === "imap.example.edu.cn"),
      "The typed server is saved with the mailbox");

    // AI Agent has its own group: sessions and alerts on one page, the hooks on the other.
    const agentGroup = [...document.querySelectorAll<HTMLElement>(".settings-sidebar__group")].find((group) => group.getAttribute("aria-label") === "AI Agent");
    check([...(agentGroup?.querySelectorAll(".settings-sidebar__item") ?? [])].map((item) => item.textContent).join("|") === "AI 会话|接入 AI 工具", "AI Agent is its own sidebar group with two pages: AI sessions, Connect AI tools");
    await openPage("agentConnect");
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    check(agentPolls() > pollsAway, "The connection page reads the agents' state");
    const connectGroups = [...document.querySelectorAll<HTMLElement>(".settings-group")];
    const markerGroup = connectGroups.find((group) => group.textContent?.includes("回复状态标记"));
    check(markerGroup && connectGroups[connectGroups.indexOf(markerGroup) - 1]?.textContent?.includes("安装/修复") && markerGroup.textContent!.includes("推荐打开"),
      "The reply status marker follows the hooks on the connection page and is marked as recommended");
    const markerSwitch = markerGroup?.querySelector<HTMLInputElement>("[role='switch']");
    check(markerSwitch && !markerSwitch.checked && markerGroup!.textContent!.includes(REPLY_MARKER.path) && markerGroup!.querySelector("pre")?.textContent === REPLY_MARKER.content,
      "The reply status marker is off by default and shows the rules file and the text it would write");
    await act(async () => { markerSwitch!.click(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    check(replyMarkerCalls.join() === "true" && markerSwitch!.checked, "Switching the reply status marker on writes it");

    await openPage("agents"); await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    const hooksLink = [...document.querySelectorAll<HTMLButtonElement>(".editor-panel .settings-link-button")].find((button) => button.textContent === "安装/修复");
    check(hooksLink, "Without hooks, the sessions page says so with a way to install them");
    await act(async () => { hooksLink!.click(); });
    check(element(".settings-sidebar__item[data-category='agentConnect']").getAttribute("aria-current") === "page", "The hooks notice on the sessions page opens the connection page");
    await openPage("agents");
    const agentRow = (title: string) => [...document.querySelectorAll<HTMLElement>(".editor-panel .settings-row")].find((row) => row.querySelector(".settings-row__title")?.textContent === title);
    for (const [title, stored] of [["Claude Code", "agentShowClaudeCode"], ["Codex", "agentShowCodex"], ["DeepSeek Harness（DSH）", "agentShowDsh"]] as [string, string][]) {
      const sourceSwitch = agentRow(title)?.querySelector<HTMLInputElement>("[role='switch']"); check(sourceSwitch?.checked, `${title} source is enabled by default`);
      await act(async () => { sourceSwitch!.click(); }); check((JSON.parse(localStorage.getItem("fly-island-settings") ?? "{}") as Record<string, boolean>)[stored] === false, `Switching ${title} off persists`);
    }
    check(!document.querySelector(".session-filter__form"), "Hide-session rules are no longer offered");
    const soundSwitch = agentRow("AI Agent 音效")?.querySelector<HTMLInputElement>("[role='switch']");
    check(soundSwitch?.checked, "Agent sounds are a single switch on the sessions page, on by default");
    await act(async () => { soundSwitch!.click(); });
    check((JSON.parse(localStorage.getItem("fly-island-agent-sounds") ?? "{}") as { enabled?: boolean }).enabled === false, "Switching agent sounds off is saved");
    const approvalSwitch = agentRow("在岛上允许或拒绝 Agent 的操作")?.querySelector<HTMLInputElement>("[role='switch']");
    check(approvalSwitch && !approvalSwitch.checked, "Approving on the island sits on the sessions page, off by default");

    await act(async () => { root.unmount(); });
    document.documentElement.dataset.testResult = "passed";
  } catch (error) {
    document.documentElement.dataset.testResult = "failed";
    messages.push(`FAIL ${String(error)}`);
    console.error(error);
  } finally {
    restore();
    document.getElementById("results")!.textContent = messages.join("\n");
  }
}
