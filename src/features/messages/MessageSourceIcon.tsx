import qqIcon from "../../assets/brands/qq.png";
import wechatIcon from "../../assets/brands/wechat.png";
import qqMailIcon from "../../assets/brands/qq-mail.png";
import { isOfficeSource, type MessageSource } from "./messagePreview";
import { MessageSquare, Send } from "lucide-react";
import "./MessageSourceIcon.css";

const SOURCE_ICONS: Record<"qq" | "wechat" | "qqMail", string> = {
  qq: qqIcon,
  wechat: wechatIcon,
  qqMail: qqMailIcon,
};

export function MessageSourceIcon({ source, size = 16 }: { source: MessageSource; icon?: string; size?: number }) {
  if (source === "plugin") return <MessageSquare size={size} aria-hidden="true" />;
  if (source === "telegram") return <Send size={size} className="message-brand-icon" aria-hidden="true" />;
  if (isOfficeSource(source)) {
    const badge = source === "dingtalk" ? "D" : source === "feishu" ? "F" : "W";
    return <span className={`message-plugin-badge message-plugin-badge--${source}`} style={{ width: size, height: size }} aria-hidden="true">{badge}</span>;
  }
  return <img className={`message-brand-icon message-brand-icon--${source}`} src={SOURCE_ICONS[source]} alt="" aria-hidden="true" width={size} height={size} draggable={false} />;
}
