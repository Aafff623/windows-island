import { readJson, writeJson } from "../../lib/storage.ts";

export type NoteTemplate = {
  id: string;
  name: string;
  content: string;
  builtin?: boolean;
};

export const NOTE_TEMPLATES_KEY = "fly-island-note-templates";

export const BUILTIN_TEMPLATES: readonly NoteTemplate[] = [
  {
    id: "daily",
    name: "daily",
    builtin: true,
    content: "---\ndate: {{date}}\nstatus: daily\n---\n\n## 今日记录\n\n- \n\n## 复盘\n\n",
  },
  {
    id: "meeting",
    name: "meeting",
    builtin: true,
    content: "---\ndate: {{date}}\nstatus: meeting\n---\n\n## 会议记录\n\n- 时间：\n- 参与人：\n\n## 结论\n\n- \n\n## 后续行动\n\n- [ ] \n",
  },
  {
    id: "review",
    name: "review",
    builtin: true,
    content: "---\ndate: {{date}}\nstatus: review\n---\n\n## 做得好的\n\n- \n\n## 需要改进\n\n- \n\n## 明天\n\n- [ ] \n",
  },
];

function normalizeTemplate(value: unknown): NoteTemplate | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<NoteTemplate>;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const content = typeof raw.content === "string" ? raw.content : "";
  if (!name || !content.trim()) return null;
  return { id: typeof raw.id === "string" && raw.id ? raw.id : `custom-${Date.now()}`, name: name.slice(0, 60), content };
}

export function loadCustomTemplates(): NoteTemplate[] {
  const value = readJson(NOTE_TEMPLATES_KEY);
  if (!Array.isArray(value)) return [];
  return value.map(normalizeTemplate).filter((template): template is NoteTemplate => template !== null);
}

export function saveCustomTemplates(templates: NoteTemplate[]) {
  return writeJson(NOTE_TEMPLATES_KEY, templates.filter((template) => !template.builtin));
}

export function allTemplates(custom: NoteTemplate[]) {
  return [...BUILTIN_TEMPLATES, ...custom];
}

/** Replaces the one placeholder a template may use with the local date. */
export function renderTemplate(template: NoteTemplate, date: string) {
  return template.content.split("{{date}}").join(date);
}
