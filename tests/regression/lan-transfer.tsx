import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { EMPTY_TRANSFER, FILE_TRANSFER_CHANGED_EVENT, type FileTransferSnapshot } from "../../src/features/file-transfer/api";
import type { FileShelfController } from "../../src/features/file-shelf/useFileShelf";
import { TransferPanel } from "../../src/features/file-transfer/TransferPanel";
import { TransferReceiveWindow } from "../../src/windows/transfer-receive/TransferReceiveWindow";

const query = new URLSearchParams(location.search);
const preview = query.has("preview");
const receiptPreview = query.get("receipt");
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
const theme = query.get("theme") === "light" ? "light" : "dark";
localStorage.setItem("fly-island-settings", JSON.stringify({ colorScheme: theme }));
document.documentElement.dataset.theme = theme;
const fixture = document.getElementById("fixture")!;
const results = document.getElementById("results")!;
const root = createRoot(fixture);
const calls: { command: string; args: Record<string, unknown> }[] = [];
const files = [
  { id: "1", path: "D:\\demo\\quarterly-notes.pdf", name: "quarterly-notes.pdf", size: 4_200_000 },
  { id: "2", path: "D:\\demo\\meeting.md", name: "Long archival project name that should truncate before the size and remove action.md", size: 32_000 },
];
let dialogResult: string[] | string | null = null;
let snapshot: FileTransferSnapshot = {
  ...EMPTY_TRANSFER,
  revision: 1,
  running: true,
  alias: "工作室电脑",
  port: 53317,
  receiveDir: "D:\\Received",
  queue: preview ? files : [],
  devices: [
    { fingerprint: "phone", alias: "随身手机", model: "Android", deviceType: "Mobile", host: "192.0.2.20", port: 53317, protocol: "https", available: true },
    { fingerprint: "laptop", alias: "设备列表里的另一台笔记本", model: null, deviceType: "Laptop", host: "192.0.2.30", port: 53317, protocol: "https", available: false },
  ],
};
const devices = snapshot.devices;
if (!preview) snapshot = { ...snapshot, devices: [] };
mockWindows("transfer-receive");
mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  calls.push({ command, args });
  if (command === "plugin:dialog|open") return dialogResult;
  if (command === "enqueue_file_transfer_paths") {
    snapshot = { ...snapshot, revision: snapshot.revision + 1, queue: files };
  }
  if (command === "set_file_transfer_settings") {
    snapshot = { ...snapshot, revision: snapshot.revision + 1, alias: String(args.alias) };
  }
  if (command === "answer_file_transfer_receive" && snapshot.receive) {
    const files = snapshot.receive.files.filter(({ id }) => (args.fileIds as string[] | undefined)?.includes(id));
    snapshot = { ...snapshot, revision: snapshot.revision + 1, receive: args.accepted ? {
      ...snapshot.receive, accepted: true, files, totalBytes: files.reduce((sum, file) => sum + file.size, 0),
    } : null };
  }
  return snapshot;
}, { shouldMockEvents: true });

const shelf = {
  items: [{ ...files[0], isDir: false, addedAt: 0, pinned: false, missing: false, unreachable: false }],
  refresh: async () => undefined,
} as FileShelfController;
function button(name: string) {
  const target = Array.from(fixture.querySelectorAll("button")).find((element) =>
    (element.getAttribute("aria-label") ?? element.textContent?.trim()) === name,
  );
  if (!target) throw new Error(`Missing button: ${name}`);
  return target;
}
async function click(name: string) {
  await act(async () => { button(name).click(); });
}

const checks: string[] = [];
function check(pass: boolean, text: string) {
  checks.push(`${pass ? "PASS" : "FAIL"} ${text}`);
}

async function run() {
  if (receiptPreview) {
    const count = receiptPreview === "batch" ? 12 : 1;
    const incoming = Array.from({ length: count }, (_, index) => ({
      id: `file-${index}`,
      name: index === 1 ? "2026 年度资料归档与交付记录（已核对）-超长文件名示例.pdf" : `传输资料-${index + 1}.jpg`,
      size: 886_784 + index * 8_192,
    }));
    const totalBytes = incoming.reduce((sum, file) => sum + file.size, 0);
    snapshot = { ...snapshot, receive: {
      sessionId: "preview", senderAlias: "随身手机", senderModel: "Vivo", senderDeviceType: "Mobile",
      totalBytes, accepted: receiptPreview === "complete", receivedBytes: 0, files: incoming,
    } };
    await act(async () => { root.render(<I18nProvider><TransferReceiveWindow /></I18nProvider>); });
    if (receiptPreview === "complete") {
      await act(async () => {
        snapshot = { ...snapshot, revision: 2, receive: null, history: [{
          id: "preview", direction: "receive", peer: "随身手机", totalBytes, finishedAt: Date.now(), outcome: "completed",
          files: incoming.map(({ name, size }) => ({ name, size, path: `D:\\Received\\${name}` })),
        }] };
        await emit(FILE_TRANSFER_CHANGED_EVENT, snapshot);
      });
    }
    return;
  }
  await act(async () => {
    root.render(<I18nProvider><TransferPanel shelf={shelf} isDropTarget={false} revealOnDoubleClick={false} /></I18nProvider>);
  });
  if (query.has("narrow")) fixture.style.width = "328px";
  if (query.has("help")) {
    await click("局域网传输帮助");
    if (preview) return;
  }
  if (!preview) {
    const helpButton = button("局域网传输帮助");
    const tab = button("局域网设备").getBoundingClientRect();
    const helpBox = helpButton.getBoundingClientRect();
    check(helpBox.left > tab.right && helpBox.top < tab.bottom && helpBox.bottom > tab.top,
      "the help button sits on the right side of the mode row");
    await click("局域网传输帮助");
    const help = fixture.querySelector<HTMLElement>(".transfer-help")!;
    const links = [...help.querySelectorAll("a")];
    check(help.textContent!.includes("无需另装 LocalSend") && help.textContent!.includes("手机、平板")
      && help.querySelectorAll("ol li").length === 4 && document.activeElement === help.querySelector("h2"),
    "help explains which devices need LocalSend and starts at the guide heading");
    check(links.map((link) => link.href).join(" ") === "https://localsend.org/download https://github.com/localsend/localsend/releases",
      "the guide links to the official download and GitHub Releases");
    for (const link of links) await act(async () => { link.click(); });
    check(links.every(({ href }) => calls.some(({ command, args }) =>
      command === "plugin:opener|open_url" && args.url === href)), "both links open through the system browser");
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    check(!help.isConnected && document.activeElement === helpButton
      && button("文件中转").getAttribute("aria-pressed") === "true", "Escape restores the shelf and returns focus to the question mark");
  }
  await click("局域网设备");
  if (preview) return;

  const midpoint = (element: Element) => {
    const { top, height } = element.getBoundingClientRect();
    return top + height / 2;
  };
  const queue = fixture.querySelector(".file-transfer__queue-panel")!;
  const nearby = fixture.querySelector(".file-transfer__device-panel")!;
  const queueActions = queue.querySelector(".file-transfer__queue-actions")!;
  const hint = queue.querySelector(".file-transfer__empty")!;
  const queueCenter = (queueActions.getBoundingClientRect().top + hint.getBoundingClientRect().bottom) / 2;
  const shelfButton = button("使用文件中转里的文件");
  check(shelfButton.classList.contains("file-transfer__secondary") && !!shelfButton.querySelector("svg")
    && hint.getBoundingClientRect().top >= queueActions.getBoundingClientRect().bottom
    && Math.abs(queueCenter - midpoint(queue)) < 8, "the empty queue centers two buttons with the send hint immediately below");
  check(Math.abs(midpoint(nearby.querySelector(".file-transfer__empty")!) - midpoint(nearby)) < 8,
    "the no-devices hint is vertically centered in the device card");
  snapshot = { ...snapshot, revision: snapshot.revision + 1, devices };
  await act(async () => { await emit(FILE_TRANSFER_CHANGED_EVENT, snapshot); });
  check(button("发送 → 随身手机").disabled, "an empty queue cannot be sent");
  await click("选择文件");
  check(calls.some(({ command }) => command === "plugin:dialog|open")
    && !calls.some(({ command }) => command === "enqueue_file_transfer_paths"), "cancelling the picker leaves the queue alone");
  dialogResult = files.map(({ path }) => path);
  await click("选择文件");
  check(calls.some(({ command, args }) => command === "enqueue_file_transfer_paths"
    && JSON.stringify(args.paths) === JSON.stringify(dialogResult)), "the native picker adds all selected files");
  check(!button("发送 → 随身手机").disabled && button("发送 → 设备列表里的另一台笔记本").disabled, "send is enabled only for an available peer with a file");
  await click("发送 → 随身手机");
  check(calls.some(({ command, args }) => command === "send_file_transfer"
    && args.fingerprint === "phone" && JSON.stringify(args.itemIds) === '["1","2"]'), "send keeps the selected peer and queue");
  await click("使用文件中转里的文件");
  check(calls.some(({ command, args }) => command === "enqueue_file_transfer_paths"
    && JSON.stringify(args.paths) === JSON.stringify([files[0].path])), "the second button queues files from the shelf");

  const columns = fixture.querySelector<HTMLElement>(".file-transfer__columns")!;
  fixture.style.width = "328px";
  check(getComputedStyle(columns).gridTemplateColumns.split(" ").length === 1 && columns.scrollWidth === columns.clientWidth,
    "narrow content uses one column without horizontal overflow");
  await click("传输历史");
  check(button("返回传输").isConnected && !fixture.contains(columns), "history replaces the queue and has a return action");
  await click("返回传输");
  await click("局域网设置");
  const form = fixture.querySelector<HTMLFormElement>(".lan-settings")!;
  const alias = form.querySelector<HTMLInputElement>("[name=alias]")!;
  alias.value = "工作室电脑二号";
  await act(async () => { form.requestSubmit(); });
  check(calls.some(({ command, args }) => command === "set_file_transfer_settings" && args.alias === "工作室电脑二号")
    && fixture.textContent!.includes("已保存"), "settings show feedback after saving");

  const request = {
    sessionId: "incoming", senderAlias: "随身手机", senderModel: "Android", senderDeviceType: "Mobile",
    accepted: false, receivedBytes: 0, totalBytes: 500,
    files: [{ id: "incoming-file", name: "handoff.md", size: 400 }, { id: "skipped", name: "skip.txt", size: 100 }],
  };
  await click("局域网设置");
  await click("文件中转");
  await click("局域网传输帮助");
  check(fixture.querySelector(".transfer-help")?.scrollWidth === fixture.querySelector(".transfer-help")?.clientWidth,
    "the help guide stays inside a narrow panel");
  snapshot = { ...snapshot, revision: snapshot.revision + 1, receive: request };
  await act(async () => { await emit(FILE_TRANSFER_CHANGED_EVENT, snapshot); });
  check(Boolean(fixture.querySelector(".transfer-help")), "an incoming request does not replace the open island page");
  await click("局域网设备");
  await click("打开接收窗口");
  check(calls.some(({ command }) => command === "open_file_receive_window"), "the LAN page can refocus the independent receive window");
  await act(async () => { root.render(<I18nProvider><TransferReceiveWindow /></I18nProvider>); });
  check(fixture.textContent!.includes("随身手机") && fixture.textContent!.includes("Android")
    && Boolean(fixture.querySelector(".lucide-smartphone")) && fixture.textContent!.includes("handoff.md")
    && calls.some(({ command, args }) => command === "set_file_receive_window_theme" && args.dark === (theme === "dark"))
    && button("接收").isConnected && button("拒绝").isConnected,
  "the independent receive window shows the sender, files and both decisions");
  await act(async () => { fixture.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1].click(); });
  dialogResult = "D:\\Selected";
  await click("更改目录");
  await click("接收");
  const accepted = calls.find(({ command, args }) => command === "answer_file_transfer_receive" && args.accepted);
  check(accepted?.args.receiveDir === "D:\\Selected" && JSON.stringify(accepted?.args.fileIds) === '["incoming-file"]'
    && fixture.querySelector("progress")?.max === 400, "accept submits the selected files and folder, then shows progress");
  snapshot = { ...snapshot, revision: snapshot.revision + 1, receive: null, history: [{
    id: request.sessionId, direction: "receive", peer: request.senderAlias, totalBytes: 400, finishedAt: Date.now(), outcome: "completed",
    files: [{ name: "handoff.md", path: "D:\\Selected\\handoff.md", size: 400 }],
  }] };
  await act(async () => { await emit(FILE_TRANSFER_CHANGED_EVENT, snapshot); });
  check(fixture.querySelector("h1")?.textContent === "接收完成" && !fixture.textContent!.includes("收到文件请求")
    && fixture.textContent!.includes("handoff.md") && button("在文件夹中显示").isConnected,
  "completion replaces the request heading and keeps the saved file visible");
  await click("复制文件");
  check(calls.some(({ command, args }) => command === "copy_file_transfer_paths_to_clipboard"
    && JSON.stringify(args.paths) === '["D:\\\\Selected\\\\handoff.md"]') && button("已复制").isConnected,
  "copy uses only the actual saved files and confirms success in place");
  const batchId = "batch";
  const saved = request.files.map(({ name, size }) => ({ name, size, path: `D:\\Selected\\${name}` }));
  await act(async () => {
    snapshot = { ...snapshot, revision: snapshot.revision + 1, receive: { ...request, sessionId: batchId, accepted: true } };
    await emit(FILE_TRANSFER_CHANGED_EVENT, snapshot);
  });
  await act(async () => {
    snapshot = { ...snapshot, revision: snapshot.revision + 1, receive: null, history: [{
      ...snapshot.history[0], id: batchId, files: saved, totalBytes: request.totalBytes,
    }] };
    await emit(FILE_TRANSFER_CHANGED_EVENT, snapshot);
  });
  await click("复制文件");
  const copies = calls.filter(({ command }) => command === "copy_file_transfer_paths_to_clipboard");
  check(JSON.stringify(copies[copies.length - 1]?.args.paths) === JSON.stringify(saved.map(({ path }) => path))
    && fixture.querySelectorAll(".transfer-receive__files li").length === 2,
  "batch completion keeps every file visible and copies the saved batch in one operation");
}

void run().catch((error: unknown) => { checks.push(`FAIL ${String(error)}`); }).finally(() => {
  if (preview || receiptPreview) return;
  results.textContent = checks.join("\n");
  document.documentElement.dataset.testResult = checks.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
});
