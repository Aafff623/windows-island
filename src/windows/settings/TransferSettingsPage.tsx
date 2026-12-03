import type { IslandSettings } from "../../features/appearance/types";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { LanSettings } from "../../features/file-transfer/LanSettings";
import { useFileTransfer } from "../../features/file-transfer/useFileTransfer";
import { useTranslation } from "../../i18n";
import { ShelfSettingsGroup } from "./ShelfSettingsGroup";

export function TransferSettingsPage({
  settings,
  onSettingsChange,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
}) {
  const t = useTranslation().fileShelf;
  const transfer = useFileTransfer();
  return (
    <>
      <ShelfSettingsGroup settings={settings} onSettingsChange={onSettingsChange} />
      <SettingsGroup title={t.lanMode} footer={(transfer.error || transfer.snapshot.error) && <p role="alert">{transfer.error || transfer.snapshot.error}</p>}>
        <LanSettings transfer={transfer} />
      </SettingsGroup>
    </>
  );
}
