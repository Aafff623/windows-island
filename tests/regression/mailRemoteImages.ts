import { sanitizeMailHtml } from "../../src/features/messages/mail/MailPanel";
import { mailContentText } from "../../src/features/messages/mail/mailText";

export async function checkMailRemoteImages(check: (value: unknown, label: string) => void) {
  const resource = `${location.origin}/mail-privacy-pixel.png`;
  const content = `<p>摘要</p>
    <img src="${resource}?absolute">
    <img src="/mail-privacy-pixel.png?relative">
    <img src="//${location.host}/mail-privacy-pixel.png?protocol-relative">
    <img src="data:image/svg+xml;base64,PHN2Zy8+">
    <template><img src="${resource}?template"></template>
    <picture><source srcset="${resource}?picture"><img src="data:image/png;base64,iVBORw0KGgo=" srcset="${resource}?srcset" style="width:24px;height:24.4px;position:fixed"></picture>
    <iframe src="${resource}?frame"></iframe>`;
  const sanitized = sanitizeMailHtml(content);
  check(/width="24"/.test(sanitized) && /height="24"/.test(sanitized) && !/style=|fixed|srcset|privacy-pixel|svg\+xml/.test(sanitized),
    "内嵌图片保留尺寸，远程地址、候选源和 SVG 被移除");
  const rendered = document.createElement("div");
  rendered.innerHTML = sanitized;
  document.body.append(rendered);
  try {
    check(mailContentText({ id: "7:20", attachments: [], contentType: "text/html", content }) === "摘要", "通知摘要只提取文本");
    await new Promise(resolve => setTimeout(resolve, 250));
    check(!performance.getEntriesByType("resource").some(entry => entry.name.includes("mail-privacy-pixel")), "解析、渲染和摘要均未发出资源请求");
  } finally {
    rendered.remove();
  }
}
