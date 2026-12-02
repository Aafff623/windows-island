import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Grip, Languages, Settings2, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useTranslation } from "../../i18n";
import { AiPanel } from "../../features/ai/AiPanel";
import { hideTranslationWindow, listenTranslationWindowOpened, setTranslationShortcut } from "../../features/translation/api";
import { useTranslationSettings } from "../../features/translation/useTranslationSettings";
import { useDocumentTheme, useStoredTheme } from "../../features/appearance/useDocumentTheme";
import { openSettingsWindow } from "../settings/api";
import "./TranslationWindow.css";

/** The AI quick window: one shell, one panel, three modes. */
export function TranslationWindow() {
  const t = useTranslation();
  const [settings] = useTranslationSettings();
  useDocumentTheme(useStoredTheme());
  const [focusSignal, setFocusSignal] = useState(0);
  const [shortcutError, setShortcutError] = useState("");
  const opener = useRef(0);

  useEffect(() => {
    void setTranslationShortcut(settings.shortcut)
      .then(() => setShortcutError(""))
      .catch((failure) => setShortcutError(String(failure)));
    // Registers the saved shortcut once on mount; the settings window registers edits as they are recorded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const opened = useCallback(() => {
    opener.current += 1;
    setFocusSignal((value) => value + 1);
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let didCancel = false;
    void listenTranslationWindowOpened(opened).then((stop) => { if (didCancel) stop(); else unlisten = stop; });
    void getCurrentWindow().isVisible().then((visible) => { if (!didCancel && visible) opened(); });
    return () => { didCancel = true; unlisten?.(); };
  }, [opened]);

  const close = () => { opener.current += 1; void hideTranslationWindow(); };
  const startWindowDrag = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button, select")) return;
    void getCurrentWindow().startDragging().catch((failure) => console.error("Cannot drag AI window", failure));
  };
  const startResize = (event: PointerEvent<HTMLDivElement>, direction: "East" | "South" | "SouthEast") => {
    if (event.button !== 0) return;
    event.stopPropagation();
    void getCurrentWindow().startResizeDragging(direction)
      .catch((failure) => console.error("Cannot resize AI window", failure));
  };

  return (
    <main className="translation-stage">
      <section className="translation-window" aria-label={t.translator.aiTitle}>
        <header className="translation-window__header" onPointerDown={startWindowDrag}>
          <span className="translation-window__mark" aria-hidden="true"><Languages size={18} /></span>
          <div className="translation-window__heading"><h1>{t.translator.aiTitle}</h1></div>
          <kbd className="translation-window__shortcut">{settings.shortcut}</kbd>
          <div className="translation-window__actions">
            <button type="button" aria-label={t.translator.settings} onClick={() => openSettingsWindow("llm")}><Settings2 size={18} /></button>
            <button type="button" aria-label={t.translator.closeLabel} onClick={close}><X size={18} /></button>
          </div>
        </header>
        <div className="translation-window__content ai-window__content">
          <AiPanel variant="window" isOpen focusSignal={focusSignal} onOpenSettings={() => openSettingsWindow("llm")} />
        </div>
        {shortcutError && <p className="translation-window__error translation-window__shortcut-error" role="alert">{shortcutError}</p>}
        <div className="translation-window__resize translation-window__resize--east" onPointerDown={(event) => startResize(event, "East")} aria-hidden="true" />
        <div className="translation-window__resize translation-window__resize--south" onPointerDown={(event) => startResize(event, "South")} aria-hidden="true" />
        <div className="translation-window__resize translation-window__resize--corner" onPointerDown={(event) => startResize(event, "SouthEast")} aria-hidden="true"><Grip size={12} /></div>
      </section>
    </main>
  );
}
