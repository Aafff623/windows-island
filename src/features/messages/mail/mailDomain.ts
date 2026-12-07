// Web addresses that follow from a mailbox address. The Rust side connects to
// imap.<domain>; the browser link mirrors it with mail.<domain>.

const QQ_DOMAINS = new Set(["qq.com", "foxmail.com", "vip.qq.com"]);
const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);
export type MailProvider = "qqMail" | "gmail" | "mail";

export function maskMailbox(email: string) {
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••";
  const prefix = Array.from(email.slice(0, at));
  const first = prefix.length > 4 ? prefix.slice(0, 2).join("") : prefix.length > 2 ? prefix[0] : "";
  const last = prefix.length > 4 ? prefix.slice(-2).join("") : "";
  return `${first}•••${last}${email.slice(at)}`;
}

function domainOf(email: string | null | undefined): string | null {
  const domain = email?.trim().toLowerCase().split("@")[1];
  return domain && /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(domain) ? domain : null;
}

/** The webmail page for an address; QQ Mail when there is no usable address yet. */
export function mailWebUrl(email: string | null | undefined): string {
  const domain = domainOf(email);
  if (!domain || QQ_DOMAINS.has(domain)) return "https://mail.qq.com/";
  if (GMAIL_DOMAINS.has(domain)) return "https://mail.google.com/";
  return `https://mail.${domain}/`;
}

export function isGmailMailbox(email: string | null | undefined): boolean {
  const domain = domainOf(email);
  return domain !== null && GMAIL_DOMAINS.has(domain);
}

export function isQQMailbox(email: string | null | undefined): boolean {
  const domain = domainOf(email);
  return domain !== null && QQ_DOMAINS.has(domain);
}

export function mailProvider(email: string | null | undefined): MailProvider {
  if (isGmailMailbox(email)) return "gmail";
  if (isQQMailbox(email)) return "qqMail";
  return "mail";
}

export const GOOGLE_APP_PASSWORD_URL = "https://support.google.com/accounts/answer/185833";

/** The IMAP / authorization-code help page only covers QQ Mail. */
export function hasQQMailHelp(email: string | null | undefined): boolean {
  const domain = domainOf(email);
  return domain === null || QQ_DOMAINS.has(domain);
}
