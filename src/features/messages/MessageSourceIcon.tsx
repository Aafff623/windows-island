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
import { isGmailMailbox, isQQMailbox } from "./mail/mailDomain";
import "./MessageSourceIcon.css";

const SOURCE_ICONS: Record<Exclude<MessageSource, "plugin">, string> = {
  qq: qqIcon,
  wechat: wechatIcon,
  qqMail: qqMailIcon,
  telegram: telegramIcon,
  dingtalk: dingtalkIcon,
  feishu: feishuIcon,
  wecom: wecomIcon,
};

export function MessageSourceIcon({ source, email, size = 16 }: { source: MessageSource; email?: string | null; icon?: string; size?: number }) {
  if (source === "plugin") return <MessageSquare size={size} aria-hidden="true" />;
  if (source === "qqMail") {
    const provider = email && isGmailMailbox(email)
      ? ["gmail", gmailIcon] as const
      : email && isQQMailbox(email) ? ["qq-mail", qqMailIcon] as const : null;
    if (provider) return <img className={`message-brand-icon message-brand-icon--${provider[0]}`} src={provider[1]} alt="" aria-hidden="true" width={size} height={size} draggable={false} />;
    return <Mail className="message-brand-icon message-brand-icon--qqMail" size={size} aria-hidden="true" />;
  }
  return <img className={`message-brand-icon message-brand-icon--${source}`} src={SOURCE_ICONS[source]} alt="" aria-hidden="true" width={size} height={size} draggable={false} />;
}
