import { useId, useRef, useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsInput } from "../../components/settings/SettingsInput";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { useTranslation } from "../../i18n";
import { loadCustomTemplates, saveCustomTemplates, type NoteTemplate } from "./noteTemplates";
import "./NoteTemplateSettings.css";

/** User templates for the daily note; built-ins stay read-only in the note's template menu. */
export function NoteTemplateSettings() {
  const t = useTranslation();
  const [templates, setTemplates] = useState<NoteTemplate[]>(loadCustomTemplates);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const nameId = useId();
  const contentId = useId();
  const nameInput = useRef<HTMLInputElement>(null);

  const persist = (next: NoteTemplate[]) => {
    setTemplates(next);
    saveCustomTemplates(next);
  };
  const reset = () => { setEditingId(null); setName(""); setContent(""); };
  const save = () => {
    if (!name.trim() || !content.trim()) return;
    const next = editingId
      ? templates.map((template) => template.id === editingId ? { ...template, name: name.trim(), content } : template)
      : [...templates, { id: `custom-${Date.now()}`, name: name.trim(), content }];
    persist(next);
    reset();
  };

  return (
    <SettingsGroup title={t.notebook.mdTemplate}>
      {templates.map((template) => (
        <SettingsRow
          key={template.id}
          title={template.name}
          description={template.content.split("\n").find((line) => line.trim())?.slice(0, 80)}
          control={
            <>
              <SettingsLinkButton onClick={() => {
                setEditingId(template.id);
                setName(template.name);
                setContent(template.content);
                nameInput.current?.focus();
              }}>{t.translator.edit}</SettingsLinkButton>
              <SettingsLinkButton tone="danger" onClick={() => {
                persist(templates.filter((item) => item.id !== template.id));
                if (editingId === template.id) reset();
              }}>{t.translator.deleteProvider}</SettingsLinkButton>
            </>
          }
        />
      ))}
      <form className="note-template-settings__editor" onSubmit={(event) => { event.preventDefault(); save(); }}>
        <SettingsRow title={t.translator.name} labelFor={nameId}>
          <SettingsInput id={nameId} ref={nameInput} value={name} placeholder={t.notebook.templateDaily} onChange={(event) => setName(event.currentTarget.value)} />
        </SettingsRow>
        <SettingsRow title={t.notebook.dailyNoteLabel} labelFor={contentId}>
          <textarea id={contentId} className="note-template-settings__content" value={content} placeholder={t.notebook.dailyPlaceholder}
            onChange={(event) => setContent(event.currentTarget.value)} rows={4} />
        </SettingsRow>
        <div className="note-template-settings__actions">
          {editingId && <SettingsLinkButton onClick={reset}>{t.translator.cancel}</SettingsLinkButton>}
          <button className="note-template-settings__save" type="submit" disabled={!name.trim() || !content.trim()}>{t.translator.save}</button>
        </div>
      </form>
    </SettingsGroup>
  );
}
