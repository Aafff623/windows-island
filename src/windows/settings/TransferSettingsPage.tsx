import type { IslandSettings } from "../../features/appearance/types";
import { ShelfSettingsGroup } from "./ShelfSettingsGroup";

/** File transfer: the shelf's switch and cleanup, plus the LAN settings shown on the transfer page. */
export function TransferSettingsPage({
  settings,
  onSettingsChange,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
}) {
  return (
    <ShelfSettingsGroup settings={settings} onSettingsChange={onSettingsChange} />
  );
}
