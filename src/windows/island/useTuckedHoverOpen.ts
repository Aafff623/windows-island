import { useCallback, useEffect, useRef } from "react";
import { logDiagnostic } from "../../features/diagnostics/api";
import { listenIslandHover } from "./api";

// The tucked island sits on the screen's top edge, where the cursor often passes on
// its way to tabs and menus: it normally slides out at once, but opens only if the cursor stays.
// Browser auto-tuck can add a dwell before it slides out, so a brief pass never reveals it.
// It opens no sooner than the slide-out ends (POSITION_ANIMATION_DURATION in
// src-tauri/src/island/geometry.rs), so the two play one after the other.
const MIN_OPEN_DELAY_MS = 320;

type TuckedHoverOptions = {
  /** Hovering a tucked island opens its panel (expand trigger "hover", see tuckedHover.ts); otherwise it only slides out. */
  opensPanel: boolean;
  delayMs: number;
  /** Extra pointer dwell before a browser-tucked island slides out. */
  hoverDwellDelayMs?: number;
  /** While a browser is foregrounded, a click is required instead of pointer dwell. */
  clickToOpen?: boolean;
  /** Still tucked to the edge, before either hover or click has revealed it. */
  isTucked: boolean;
  /**
   * The island is out only for the cursor (collapsed, sliding back once it leaves).
   * A cursor that comes back before it has slid back opens the panel too.
   */
  isPeeking: boolean;
  /** Slides the island out under the cursor (useIslandNavigation's peekIsland). */
  onPeek: () => void;
  /** Opens the current page. */
  onOpen: () => void;
  /** Opens on an explicit click, without waiting for the hover or slide timer. */
  onClickOpen: () => void;
  /** Game mode: the cursor on a tucked island does nothing at all. */
  blocked: boolean;
  /** The island was tucked so that it slides back once the cursor leaves. */
  retractsAfterPeek: boolean;
  /** Keeps that after opening, so the panel closes and the island slides back with it. */
  resumePeek: () => void;
};

/** What the cursor arriving on a tucked island does; returns the handler for that moment. */
export function useTuckedHoverOpen(options: TuckedHoverOptions) {
  // The hover listener lives as long as the island; it reads the latest options.
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const hoveringRef = useRef(false);
  const dwellTimerRef = useRef<number | undefined>(undefined);
  const openTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.clearTimeout(dwellTimerRef.current);
    window.clearTimeout(openTimerRef.current);
  }, [options.clickToOpen, options.hoverDwellDelayMs]);

  const scheduleOpen = useCallback(() => {
    window.clearTimeout(openTimerRef.current);
    if (!optionsRef.current.opensPanel) return;
    openTimerRef.current = window.setTimeout(() => {
      // The page sees the cursor before the native hover event arrives.
      if (!hoveringRef.current && !document.querySelector(".island:hover")) return;
      const { blocked, onOpen, retractsAfterPeek, resumePeek } = optionsRef.current;
      if (blocked) return;
      onOpen();
      if (retractsAfterPeek) resumePeek();
    }, Math.max(optionsRef.current.delayMs, MIN_OPEN_DELAY_MS));
  }, []);

  const handleHover = useCallback(() => {
    const { isTucked, blocked, clickToOpen, hoverDwellDelayMs = 0 } = optionsRef.current;
    if (!isTucked || clickToOpen) return;
    if (blocked) {
      logDiagnostic("island", "peek_blocked", { reason: "game_mode" });
      return;
    }
    window.clearTimeout(dwellTimerRef.current);
    const reveal = () => {
      const latest = optionsRef.current;
      if (!latest.isTucked || latest.blocked || latest.clickToOpen) return;
      if (hoverDwellDelayMs > 0 && !hoveringRef.current && !document.querySelector(".island:hover")) return;
      latest.onPeek();
      scheduleOpen();
    };
    if (hoverDwellDelayMs <= 0) reveal();
    else dwellTimerRef.current = window.setTimeout(reveal, hoverDwellDelayMs);
  }, [scheduleOpen]);

  useEffect(() => {
    let didCancel = false;
    let unlisten: (() => void) | null = null;
    void listenIslandHover((inside) => {
      hoveringRef.current = inside;
      if (!inside) {
        window.clearTimeout(dwellTimerRef.current);
        window.clearTimeout(openTimerRef.current);
      }
      // WebView can miss mouseenter when Windows turns off click-through under the cursor.
      else if (optionsRef.current.isTucked) handleHover();
      // Returning to an island that has not slid away does not fire a tucked mouseenter.
      else if (optionsRef.current.isPeeking && !optionsRef.current.clickToOpen) scheduleOpen();
    })
      .then((next) => {
        if (didCancel) next();
        else unlisten = next;
      })
      .catch((error) => console.error("Failed to listen for island hover", error));
    return () => {
      didCancel = true;
      unlisten?.();
      window.clearTimeout(dwellTimerRef.current);
      window.clearTimeout(openTimerRef.current);
    };
  }, [handleHover, scheduleOpen]);

  const handleClick = useCallback(() => {
    if (optionsRef.current.blocked) return;
    window.clearTimeout(dwellTimerRef.current);
    window.clearTimeout(openTimerRef.current);
    optionsRef.current.onClickOpen();
  }, []);

  return { handleHover, handleClick };
}
