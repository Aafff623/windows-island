import { normalizeMailAccounts, type MailAccountSettings } from "./mailAccounts.ts";
import { readJson, writeJson } from "../../../lib/storage.ts";

export const SETTINGS_KEY = "fly-island-qq-mail-settings";
const TRIAGE_PROVIDER_KEY = "fly-island-mail-triage-provider";

export function loadMailTriageProvider() {
  const value = readJson(TRIAGE_PROVIDER_KEY);
  return typeof value === "string" ? value : null;
}

export function saveMailTriageProvider(value: string | null) {
  return writeJson(TRIAGE_PROVIDER_KEY, value);
}

/** Saved mailboxes; the single-account format of older versions is read too. */
export function loadMailAccounts(): MailAccountSettings[] {
  try {
    return normalizeMailAccounts(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null"));
  } catch { return []; }
}

export function saveMailAccounts(accounts: MailAccountSettings[]) {
  if (accounts.length === 0) {
    localStorage.removeItem(SETTINGS_KEY);
    return;
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({
    accounts: accounts.map(({ email, host, enabled }) => ({ email, host, enabled })),
  }));
}
