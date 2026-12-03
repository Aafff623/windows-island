import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { EMPTY_TRANSFER, FILE_TRANSFER_CHANGED_EVENT, type FileTransferSnapshot } from "../../src/features/file-transfer/api";
import type { FileShelfController } from "../../src/features/file-shelf/useFileShelf";
import { TransferPanel } from "../../src/features/file-transfer/TransferPanel";

const query = new URLSearchParams(location.search);
const preview = query.has("preview");
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
document.documentElement.dataset.theme = query.get("theme") === "light" ? "light" : "dark";
const fixture = document.getElementById("fixture")!;
const results = document.getElementById("results")!;
const root = createRoot(fixture);
const calls: { command: string; args: Record<string, unknown> }[] = [];
const files = [
  { id: "1", path: "D:\\demo\\quarterly-notes.pdf", name: "quarterly-notes.pdf", size: 4_200_000 },
  { id: "2", path: "D:\\demo\\meeting.md", name: "Long archival project name that should truncate before the size and remove action.md", size: 32_000 },
];
let dialogResult: string[] | null = null;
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
  await act(async () => {
    root.render(<I18nProvider><TransferPanel shelf={shelf} isDropTarget={false} revealOnDoubleClick={false} /></I18nProvider>);
  });
  await click("局域网设备");
  if (query.has("narrow")) fixture.style.width = "328px";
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
    sessionId: "incoming", senderAlias: "随身手机", accepted: false, receivedBytes: 0, totalBytes: 400,
    files: [{ id: "incoming-file", name: "handoff.md", size: 400 }],
  };
  await click("局域网设置");
  await click("文件中转");
  await act(async () => { await emit(FILE_TRANSFER_CHANGED_EVENT, { ...snapshot, revision: snapshot.revision + 1, receive: request }); });
  check(fixture.querySelector(".file-transfer__receive") !== null, "an incoming request brings the LAN actions into view");
}

void run().catch((error: unknown) => { checks.push(`FAIL ${String(error)}`); }).finally(() => {
  if (preview) return;
  results.textContent = checks.join("\n");
  document.documentElement.dataset.testResult = checks.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
});
