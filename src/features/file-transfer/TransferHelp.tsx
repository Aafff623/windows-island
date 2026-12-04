import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "../../i18n";
import "./TransferHelp.css";

export function TransferHelp({ onClose }: { onClose: () => void }) {
  const t = useTranslation();
  const text = t.fileShelf.lanHelp;
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [openFailed, setOpenFailed] = useState(false);
  const links = [
    { href: "https://localsend.org/download", label: text.officialDownload },
    { href: "https://github.com/localsend/localsend/releases", label: "GitHub Releases" },
  ];

  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  const open = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isTauri()) return;
    event.preventDefault();
    setOpenFailed(false);
    try {
      await openUrl(event.currentTarget.href);
    } catch {
      setOpenFailed(true);
    }
  };

  return (
    <section className="transfer-help" aria-labelledby={titleId}>
      <header className="transfer-help__header">
        <button type="button" className="file-transfer__icon" aria-label={t.fileShelf.backToTransfer} onClick={onClose}>
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <h2 ref={heading} id={titleId} tabIndex={-1}>{text.title}</h2>
      </header>
      <div className="transfer-help__intro">
        <p><strong>{text.islandDevices}</strong></p>
        <p>{text.otherDevices}</p>
      </div>
      <div className="transfer-help__links">
        {links.map(({ href, label }) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" onClick={(event) => void open(event)}>
            {label}<ExternalLink size={13} aria-hidden="true" />
          </a>
        ))}
      </div>
      {openFailed && <p className="file-transfer__error" role="alert">{t.settings.project.openFailed}</p>}
      <ol className="transfer-help__steps">{text.steps.map((step) => <li key={step}>{step}</li>)}</ol>
    </section>
  );
}
