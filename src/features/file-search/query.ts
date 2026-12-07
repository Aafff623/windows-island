type SearchIntent = {
  terms?: string[];
  extensions?: string[];
  modified?: string;
  minSize?: string;
  maxSize?: string;
};

const dates = new Set(["today", "yesterday", "thisweek", "lastweek", "thismonth", "lastmonth"]);
const keys = new Set(["terms", "extensions", "modified", "minSize", "maxSize"]);

export function makeEverythingQuery(text: string, extension: string): string {
  const suffix = extension.trim().replace(/^\./, "");
  if (suffix && !/^[a-z0-9]{1,16}$/i.test(suffix)) throw new Error("invalidQuery");
  const term = text.trim();
  return [term && `<${term}>`, suffix && `ext:${suffix}`].filter(Boolean).join(" ");
}

export function compileSearchIntent(output: string): string {
  try {
    const value: unknown = JSON.parse(output.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"));
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !keys.has(key))) throw new Error();
    const { terms = [], extensions = [], modified, minSize, maxSize } = value as SearchIntent;
    if (!Array.isArray(terms) || terms.length > 6 || !terms.every((term) =>
      typeof term === "string" && /^[\p{L}\p{N}_. -]{1,80}$/u.test(term) && term.trim())) throw new Error();
    if (!Array.isArray(extensions) || extensions.length > 8 || !extensions.every((ext) =>
      typeof ext === "string" && /^[a-z0-9]{1,16}$/i.test(ext))) throw new Error();
    if (modified !== undefined && (typeof modified !== "string" || !dates.has(modified))) throw new Error();
    const validSize = (size: unknown) => typeof size === "string" && /^[1-9]\d{0,8}(?:kb|mb|gb|tb)?$/i.test(size);
    if (minSize !== undefined && !validSize(minSize)) throw new Error();
    if (maxSize !== undefined && !validSize(maxSize)) throw new Error();
    const query = [
      ...terms.map((term) => `"${term.trim()}"`),
      extensions.length ? `ext:${extensions.join(";")}` : "",
      modified ? `dm:${modified}` : "",
      minSize ? `size:>=${minSize}` : "",
      maxSize ? `size:<=${maxSize}` : "",
    ].filter(Boolean).join(" ");
    if (!query) throw new Error();
    return query;
  } catch {
    throw new Error("invalidIntent");
  }
}
