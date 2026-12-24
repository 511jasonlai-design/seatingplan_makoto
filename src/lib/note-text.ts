export function displayNoteLabel(label: string): string {
  return label === "送迎" ? "送迎メモ" : label;
}

export function appendNoteName(value: string, name: string): string {
  const current = value.trim();
  const next = name.trim();
  if (!next) return value;
  if (!current) return next;
  const parts = current.split(/[、,]/).map((part) => part.trim());
  if (parts.includes(next) || current.includes(next)) return value;
  return `${current}、${next}`;
}
