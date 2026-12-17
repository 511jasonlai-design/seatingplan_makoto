import { ValidationError, cleanName } from "./validate";

export type ParsedPerson = { number: number | null; name: string };

function normalizeWidth(value: string): string {
  return value
    .replace(/\u3000/g, " ")
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, ".");
}

export function parseRosterText(text: string): { people: ParsedPerson[]; warnings: string[] } {
  const warnings: string[] = [];
  const lines = text.split(/\r?\n/);
  if (lines.length > 800) throw new ValidationError("一度に取り込めるのは500人までです");
  const people: ParsedPerson[] = [];
  const seenNumbers = new Set<number>();
  for (const raw of lines) {
    const line = normalizeWidth(raw).trim();
    if (!line || line.startsWith("#")) continue;
    if (/^(番号|座號|座席|氏名|名前|職員)/.test(line)) continue;
    let number: number | null = null;
    let name = line;
    const matched = line.match(/^(\d{1,4})\s*[.、,，:：)\]）]?\s*(.*)$/);
    if (matched && matched[2].trim()) {
      number = Number(matched[1]);
      name = matched[2];
    }
    const cleaned = cleanName(name);
    if (!cleaned || /^\d+$/.test(cleaned)) {
      warnings.push(`読み飛ばしました: ${line.slice(0, 40)}`);
      continue;
    }
    if (number != null && (number < 1 || number > 9999)) {
      warnings.push(`番号を読み飛ばしました: ${line.slice(0, 40)}`);
      number = null;
    }
    if (number != null) {
      if (seenNumbers.has(number)) warnings.push(`番号 ${number} が重複しているため、あとの行を使います`);
      seenNumbers.add(number);
      const index = people.findIndex((person) => person.number === number);
      if (index >= 0) people.splice(index, 1);
    }
    people.push({ number, name: cleaned });
    if (people.length > 500) throw new ValidationError("一度に取り込めるのは500人までです");
  }
  return { people, warnings };
}
