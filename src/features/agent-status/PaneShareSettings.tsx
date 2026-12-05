import { useState, type FormEvent } from "react";
import { useTranslation } from "../../i18n";
import type { PaneSharesController } from "./usePaneShares";

export function PaneShareSettings({ share }: { share: PaneSharesController }) {
  const t = useTranslation().agent.paneQuota.sharing;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setNotice("");
    try { await action(); } catch (error) {
      const code = typeof error === "string" ? error : "cache_error";
      setNotice(t.status[code] ?? t.error);
    } finally { setBusy(false); }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const label = String(data.get("label") ?? "");
    const fingerprint = String(data.get("fingerprint") ?? "");
    const invitation = String(data.get("invitation") ?? "");
    const secret = form.elements.namedItem("invitation") as HTMLTextAreaElement | null;
    if (secret) secret.value = "";
    void run(async () => {
      await share.add(label, invitation, fingerprint);
      form.reset();
    });
  };
  return (
    <details className="pane-quota__share">
      <summary>{t.manage}</summary>
      <form onSubmit={submit}>
        <label>{t.label}<input name="label" required maxLength={40} /></label>
        <label>{t.fingerprint}<input name="fingerprint" required maxLength={64} autoComplete="off" spellCheck={false} /></label>
        <label>{t.invite}<textarea name="invitation" required rows={2} maxLength={12000} autoComplete="off" spellCheck={false} /></label>
        <p>{t.verify}</p>
        <button type="submit" disabled={busy}>{t.add}</button>
      </form>
      <ul>
        {share.sources.map((source) => (
          <li key={source.id}>
            <span>{source.label} · {t.status[source.status] ?? t.error}</span>
            <button type="button" disabled={busy} onClick={() => void run(() => share.remove(source.id))}>{t.remove}</button>
          </li>
        ))}
      </ul>
      {(notice || share.error) && <p role="status">{notice || t.status[share.error] || t.error}</p>}
    </details>
  );
}
