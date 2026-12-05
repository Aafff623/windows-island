import { cancelAiStream, listenAiStream, startAiStream } from "../../ai/api";
import type { LlmProvider } from "../../ai/providers";
import type { MailMessage } from "./api";
import { mailTriagePrompt, parseMailPriorities, type MailPriority } from "./mailTriage";

export async function classifyMail(provider: LlmProvider, items: MailMessage[], signal: AbortSignal) {
  signal.throwIfAborted();
  const requestId = crypto.randomUUID();
  let reply = "";
  let resolveResult: (value: MailPriority[]) => void = () => {};
  let rejectResult: (reason: unknown) => void = () => {};
  const result = new Promise<MailPriority[]>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  const unlisten = await listenAiStream(({ payload }) => {
    if (payload.requestId !== requestId || signal.aborted) return;
    if (payload.type === "delta" && payload.channel === "content") {
      reply += payload.text;
      if (reply.length > 4096) {
        rejectResult(new Error("Mail classification output was too long"));
        void cancelAiStream(requestId).catch(() => undefined);
      }
    }
    if (payload.type === "done") {
      try { resolveResult(parseMailPriorities(reply, items.length)); }
      catch (error) { rejectResult(error); }
    }
    if (payload.type === "error" || payload.type === "cancelled") rejectResult(new Error("Mail classification did not finish"));
  });
  const abort = () => {
    rejectResult(signal.reason);
    void cancelAiStream(requestId).catch(() => undefined);
  };
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", abort, { once: true });
    void startAiStream({
      requestId, providerId: provider.id, model: provider.model, baseUrl: provider.baseUrl,
      requiresKey: provider.requiresKey, messages: mailTriagePrompt(items),
    }).then(() => { if (signal.aborted) abort(); }, rejectResult);
    return await result;
  } finally {
    signal.removeEventListener("abort", abort);
    unlisten();
  }
}
