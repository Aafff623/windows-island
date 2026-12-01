import { FolderInput } from "lucide-react";
import { useTranslation } from "../../i18n";
import "./TransferPanel.css";

/**
 * Placeholder for the LocalSend transfer page. The old file shelf has been removed; this page
 * keeps the product entry while the native LocalSend core is wired in the next phase.
 */
export function TransferPanel() {
  const text = useTranslation().fileShelf;
  return (
    <div className="file-transfer-placeholder">
      <FolderInput size={24} strokeWidth={1.5} aria-hidden="true" />
      <strong>{text.title}</strong>
      <span>{text.empty}</span>
      <span className="file-transfer-placeholder__hint">{text.dropHint}</span>
    </div>
  );
}
