import qqIcon from "../../assets/brands/qq.png";
import wechatIcon from "../../assets/brands/wechat.png";
import qqMailIcon from "../../assets/brands/qq-mail.png";
import gmailIcon from "../../assets/brands/gmail.png";
import telegramIcon from "../../assets/brands/telegram.svg";
import dingtalkIcon from "../../assets/brands/dingtalk.svg";
import feishuIcon from "../../assets/brands/feishu.svg";
import wecomIcon from "../../assets/brands/wecom.svg";
import type { MessageSource } from "./messagePreview";
import { Mail, MessageSquare } from "lucide-react";
import "./MessageSourceIcon.css";

const SOURCE_ICONS: Record<Exclude<MessageSource, "plugin" | "mail">, string> = {
  qq: qqIcon,
  wechat: wechatIcon,
  qqMail: qqMailIcon,
  gmail: gmailIcon,
  telegram: telegramIcon,
  dingtalk: dingtalkIcon,
  feishu: feishuIcon,
  wecom: wecomIcon,
};

export function MessageSourceIcon({ source, size = 16 }: { source: MessageSource; icon?: string; size?: number }) {
  if (source === "plugin") return <MessageSquare size={size} aria-hidden="true" />;
  if (source === "mail") return <Mail className="message-brand-icon message-brand-icon--mail" size={size} aria-hidden="true" />;
  return <img className={`message-brand-icon message-brand-icon--${source}`} src={SOURCE_ICONS[source]} alt="" aria-hidden="true" width={size} height={size} draggable={false} />;
}
