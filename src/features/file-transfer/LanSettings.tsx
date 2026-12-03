import { useState } from "react";
import { useTranslation } from "../../i18n";
import type { useFileTransfer } from "./useFileTransfer";
import "./LanSettings.css";

export function LanSettings({ transfer }: { transfer: ReturnType<typeof useFileTransfer> }) {
  const t = useTranslation().fileShelf;
  const { snapshot, busy, saveSettings } = transfer;
  const [saved, setSaved] = useState(false);
  if (!snapshot.alias) return <p className="lan-settings__notice">{t.serviceStarting}</p>;

  return (
    <form className="lan-settings" key={JSON.stringify([snapshot.alias, snapshot.configuredPort, snapshot.receiveDir])}
      onChange={() => setSaved(false)}
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setSaved(await saveSettings(
          String(data.get("alias")).trim(),
          Number(data.get("port")),
          String(data.get("directory")).trim(),
        ));
      }}>
      <label className="lan-settings__field">
        <span>{t.deviceName}</span>
        <input name="alias" defaultValue={snapshot.alias} required disabled={busy} />
      </label>
      <label className="lan-settings__field">
        <span>{t.portLabel}</span>
        <input name="port" type="number" min={0} max={65535} defaultValue={snapshot.configuredPort} required disabled={busy} />
      </label>
      <label className="lan-settings__field lan-settings__directory">
        <span>{t.receiveDir}</span>
        <input name="directory" defaultValue={snapshot.receiveDir} disabled={busy} />
      </label>
      <div className="lan-settings__footer">
        <p className={`lan-settings__notice${saved ? " lan-settings__status" : ""}`} role="status">{saved ? t.settingsSaved : t.networkRestart}</p>
        <button type="submit" disabled={busy}>{t.saveSettings}</button>
      </div>
    </form>
  );
}
