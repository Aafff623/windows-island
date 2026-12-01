/**
 * Legacy lyrics settings kept so older stored settings still normalize. The music feature is
 * gone; these fields are no longer shown or consumed by the island.
 */
export type LyricsSettingValues = {
  lyricsFolder: string;
  lyricsOnline: boolean;
  lyricsChinese: boolean;
  lyricWordFill: boolean;
  lyricsAppleMusic: boolean;
  lyricsLxPort: number;
  lyricsOffsetMs: number;
};

export const DEFAULT_LYRICS_SETTINGS: LyricsSettingValues = {
  lyricsFolder: "",
  lyricsOnline: true,
  lyricsChinese: true,
  lyricWordFill: false,
  lyricsAppleMusic: false,
  lyricsLxPort: 23330,
  lyricsOffsetMs: 0,
};

export function normalizeLyricsSettings(saved: Partial<Record<keyof LyricsSettingValues, unknown>> | null | undefined): LyricsSettingValues {
  return {
    ...DEFAULT_LYRICS_SETTINGS,
    lyricsOnline: saved?.lyricsOnline !== false,
    lyricsChinese: saved?.lyricsChinese !== false,
    lyricWordFill: saved?.lyricWordFill === true,
    lyricsAppleMusic: saved?.lyricsAppleMusic === true,
    lyricsLxPort: typeof saved?.lyricsLxPort === "number" && Number.isFinite(saved.lyricsLxPort)
      && saved.lyricsLxPort >= 1 && saved.lyricsLxPort <= 65535 ? Math.round(saved.lyricsLxPort) : 23330,
  };
}
