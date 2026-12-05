import { useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { providerFor } from "../../ai/providers";
import { useLlmSettings } from "../../ai/useLlmSettings";
import type { MailMessage, MailSnapshot } from "./api";
import { inMailRange, mailPriority, type MailPriority } from "./mailTriage";
import { classifyMail } from "./mailTriageRequest";
import { loadMailTriageProvider, saveMailTriageProvider } from "./storage";

export const mailTriageKey = (email: string, id: string) => `${email}|${id}`;
const BATCH_SIZE = 12;
const REQUEST_MS = 25_000;

export function useMailTriage(mailboxes: MailSnapshot[], enabled: boolean) {
  const [settings] = useLlmSettings();
  const provider = useMemo(() => providerFor(settings), [settings]);
  const signature = provider?.model && provider.baseUrl ? JSON.stringify([provider.id, provider.baseUrl, provider.model]) : null;
  const [acceptedProvider, setAcceptedProvider] = useState(loadMailTriageProvider);
  const active = Boolean(enabled && signature && acceptedProvider === signature);
  const [cache, setCache] = useState<{ provider: string; labels: Map<string, MailPriority> }>();
  const [failure, setFailure] = useState<{ provider: string; keys: Set<string> }>();
  const [pending, setPending] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => { request.current?.abort(); request.current = null; }, [active, signature]);

  useEffect(() => {
    if (!active || !signature || !provider || !isTauri() || request.current) return;
    const candidates = mailboxes.flatMap(({ email, enabled, status, items }) =>
      email && enabled && status === "connected" ? items.map((item) => ({ item, key: mailTriageKey(email, item.id) })) : []);
    const known = cache?.provider === signature ? cache.labels : new Map<string, MailPriority>();
    const failed = failure?.provider === signature ? failure.keys : new Set<string>();
    const now = Date.now();
    const batch = candidates.filter(({ item, key }) =>
      item.unread && inMailRange(item, "week", now) && mailPriority(item) === "regular" && !known.has(key) && !failed.has(key))
      .sort((left, right) => (right.item.receivedAt ?? 0) - (left.item.receivedAt ?? 0)).slice(0, BATCH_SIZE);
    if (!batch.length) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_MS);
    void classifyMail(provider, batch.map(({ item }) => item), controller.signal).then((labels) => {
      if (request.current !== controller) return;
      const activeKeys = new Set(candidates.map(({ key }) => key));
      const next = new Map([...known].filter(([key]) => activeKeys.has(key)));
      batch.forEach(({ key }, index) => next.set(key, labels[index]));
      setCache({ provider: signature, labels: next });
      setFailure({ provider: signature, keys: new Set([...failed].filter((key) => activeKeys.has(key))) });
    }, () => {
      if (request.current !== controller) return;
      const activeKeys = new Set(candidates.map(({ key }) => key));
      setFailure({ provider: signature, keys: new Set([...failed, ...batch.map(({ key }) => key)].filter((key) => activeKeys.has(key))) });
    }).finally(() => {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    });
  }, [active, cache, failure, mailboxes, pending, provider, signature]);

  const priorityFor = (email: string | null, item: MailMessage) => {
    const label = active && email && cache?.provider === signature ? cache?.labels.get(mailTriageKey(email, item.id)) : undefined;
    return mailPriority(item, label);
  };

  return {
    active, pending: active && pending, failed: saveFailed || (active && failure?.provider === signature && failure.keys.size > 0),
    providerLabel: signature && provider ? `${provider.name} · ${provider.model}` : null, priorityFor,
    toggle: () => {
      const next = active ? null : signature;
      if (!saveMailTriageProvider(next)) { setSaveFailed(true); return; }
      setSaveFailed(false);
      setFailure(undefined);
      setPending(false);
      setAcceptedProvider(next);
    },
  };
}
