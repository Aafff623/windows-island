import { useEffect, useRef, useSyncExternalStore } from "react";
import { Download } from "lucide-react";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import { cancelDownload, checkForUpdate, downloadFound, getUpdateState, installUpdate, subscribeToUpdate } from "./updaterController";
import "./UpdateCenter.css";

export function UpdateCenter({ expanded }: { expanded: boolean }) {
  const t = useTranslation().settings.project.autoUpdate;
  const state = useSyncExternalStore(subscribeToUpdate, getUpdateState);
  const { stage, version, nextVersion, notes, downloaded, total, detail } = state;
  const percent = total > 0 ? Math.min(100, Math.round(downloaded * 100 / total)) : null;
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const open = () => {
    dialog.current?.showModal();
    if (stage === "idle" || stage === "latest" || stage === "error") void checkForUpdate();
  };
  useEffect(() => {
    if (!expanded) dialog.current?.close();
  }, [expanded]);
  const status = {
    idle: t.idle, checking: t.checking, latest: t.latest, available: t.available(nextVersion),
    downloading: t.downloading(nextVersion, percent), ready: t.ready(nextVersion),
    installing: t.installing, done: t.done, error: t.error(detail), disabled: t.disabled,
  }[stage];

  return (
    <>
      <button ref={trigger} type="button" className="icon-button island-update-center-button" aria-label={t.center}
        onClick={(event) => { event.stopPropagation(); open(); }}>
        <Download size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      </button>
      <dialog ref={dialog} className="island-update-center" aria-label={t.center}
        onClose={() => trigger.current?.focus()} onClick={(event) => event.stopPropagation()}>
        <header>
          <strong>{t.center}</strong>
          <span>{version && `v${version}`}</span>
        </header>
        <p role="status">{status}</p>
        {stage === "downloading" && <progress aria-label={status} max={100} value={percent ?? undefined} />}
        {notes && <pre tabIndex={0}>{notes}</pre>}
        {detail && stage !== "error" && <p role="alert">{t.error(detail)}</p>}
        {stage === "ready" && <p>{t.readyHint}</p>}
        <footer>
          <SettingsLinkButton onClick={() => dialog.current?.close()}>{t.close}</SettingsLinkButton>
          {stage === "downloading" && <SettingsLinkButton onClick={() => void cancelDownload()}>{t.cancelDownload}</SettingsLinkButton>}
          {stage === "available" && <SettingsLinkButton onClick={() => void downloadFound()}>{detail ? t.retry : t.download}</SettingsLinkButton>}
          {stage === "ready" && <SettingsLinkButton onClick={() => void installUpdate()}>{t.installNow}</SettingsLinkButton>}
          {stage === "error" && nextVersion && <SettingsLinkButton onClick={() => void installUpdate()}>{t.installNow}</SettingsLinkButton>}
          {(stage === "idle" || stage === "latest" || (stage === "error" && !nextVersion)) && (
            <SettingsLinkButton onClick={() => void checkForUpdate()}>{t.check}</SettingsLinkButton>
          )}
        </footer>
      </dialog>
    </>
  );
}
