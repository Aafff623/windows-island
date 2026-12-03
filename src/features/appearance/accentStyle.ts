import type { CSSProperties } from "react";

/** Theme tokens shared by active tabs, focus rings and selected rows. */
export function accentStyle(accent: string): CSSProperties {
  return {
    "--color-accent": accent,
    "--color-accent-soft": `color-mix(in srgb, ${accent} 15%, transparent)`,
    "--color-accent-line": `color-mix(in srgb, ${accent} 34%, transparent)`,
    "--color-focus-ring": `color-mix(in srgb, ${accent} 88%, transparent)`,
    "--color-focus-ring-soft": `color-mix(in srgb, ${accent} 72%, transparent)`,
  } as CSSProperties;
}
