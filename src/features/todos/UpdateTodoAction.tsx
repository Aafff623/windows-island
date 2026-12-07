import { useSyncExternalStore } from "react";
import { RefreshCcw } from "lucide-react";
import { useTranslation } from "../../i18n";
import { downloadFound, getUpdateState, installUpdate, subscribeToUpdate } from "../updater/updaterController";
import "./UpdateTodoAction.css";

export function UpdateTodoAction() {
  const { update: t, autoUpdate: actions } = useTranslation().settings.project;
  const { stage, downloaded, total } = useSyncExternalStore(subscribeToUpdate, getUpdateState);
  const busy = stage === "downloading" || stage === "installing";
  const action = stage === "installing" ? t.installing : stage === "downloading"
    ? total > 0 ? t.updateDownloading(Math.min(100, Math.round(downloaded / total * 100))) : t.downloadingUnknown
    : stage === "error" ? t.failedRetry : stage === "ready" ? actions.installNow : actions.download;

  return (
    <button
      className={`todo-start todo-start--update${busy ? " todo-start--busy" : ""}`}
      type="button"
      title={action}
      aria-label={busy ? action : `${action} · ${t.availableHint}`}
      disabled={busy}
      onClick={() => void (stage === "ready" || stage === "error" ? installUpdate() : downloadFound())}
    >
      <RefreshCcw size={13} strokeWidth={2.4} />
      <span>{action}</span>
      {!busy && <span className="todo-update-dot" aria-hidden="true" />}
    </button>
  );
}
