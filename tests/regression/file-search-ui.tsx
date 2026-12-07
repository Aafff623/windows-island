import { act } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { FileSearchPanel } from "../../src/features/file-search/FileSearchPanel";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
const checks: string[] = [];
const check = (value: unknown, label: string) => {
  if (!value) throw new Error(label);
  checks.push(`PASS ${label}`);
};
const fixture = document.querySelector<HTMLElement>("#fixture")!;
fixture.style.width = "860px";
fixture.style.height = "620px";
const root = createRoot(fixture);
const paint = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
const button = (label: string) => [...fixture.querySelectorAll("button")].find((node) => node.textContent?.includes(label))!;

try {
  await act(async () => root.render(<I18nProvider><FileSearchPanel standalone /></I18nProvider>));
  await paint();
  const header = fixture.querySelector(".file-search__header")!;
  const setup = fixture.querySelector(".file-search__setup")!;
  const modes = fixture.querySelector(".file-search__modes")!;
  const composer = fixture.querySelector(".file-search__composer")!;
  const empty = fixture.querySelector(".file-search__empty")!;
  check(header.textContent?.includes("搜索") && header.querySelector(".file-search__heading-icon")
    && header.querySelector(".file-search__download")?.textContent?.includes("官方下载"),
  "搜索头部使用统一标题、图标和次要下载动作");
  check(setup.textContent?.includes("Everything") && modes.querySelectorAll("button[aria-pressed]").length === 2
    && composer.querySelectorAll("input").length === 2 && composer.querySelector(".file-search__submit"),
  "安装提示、分段模式和搜索框组成同一套面板层级");
  check(empty.textContent?.includes("准备就绪") && empty.textContent?.includes("Everything 查询语法"),
    "未搜索时用空态填满面板而不是留下裸空白");

  await act(async () => button("AI 搜索").click());
  await paint();
  check(fixture.querySelector(".file-search__privacy")?.textContent?.includes("默认模型服务")
    && fixture.querySelector(".file-search__convert")?.textContent?.includes("转换成查询"),
  "AI 模式沿用同一搜索框并显示转换动作");

  await act(async () => button("本地搜索").click());
  fixture.style.width = "360px";
  await paint();
  const narrow = fixture.querySelector<HTMLElement>(".file-search")!;
  check(narrow.scrollWidth <= narrow.clientWidth + 1 && fixture.querySelector(".file-search__extension")
    && fixture.querySelector(".file-search__empty"),
  "窄宽度下搜索框不横向溢出，后缀和空态仍可见");

  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  document.documentElement.dataset.testResult = "failed";
  console.error(error);
  checks.push(`FAIL ${String(error)}`);
} finally {
  document.querySelector("#results")!.textContent = checks.join("\n");
}
