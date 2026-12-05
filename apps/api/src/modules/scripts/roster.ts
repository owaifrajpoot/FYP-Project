import ExcelJS from "exceljs";

/**
 * Read the first sheet of an Excel class list (.xlsx) and turn it into CSV text for parseRoster.
 * Teachers can upload the sheet exactly as the department gives it to them.
 */
export async function xlsxToCsv(buffer: Buffer): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return "";
  const lines: string[] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= row.cellCount; c++) {
      const text = row.getCell(c).text.trim();
      cells.push(/[",;\t\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
    }
    if (cells.some(Boolean)) lines.push(cells.join(","));
  });
  return lines.join("\n");
}

/**
 * Parse a class list exported from Excel as CSV. Accepts a header row with columns such as
 * "Roll No", "Name", "Section" in any order, or plain "rollNo,name" rows without a header.
 */
export interface RosterRow {
  rollNo: string;
  name: string;
  section?: string;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === ";" || ch === "\t") {
      cells.push(cell.trim());
      cell = "";
    } else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export function parseRoster(csv: string): { rows: RosterRow[]; errors: string[] } {
  const lines = csv.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { rows: [], errors: ["The file is empty"] };
  const header = splitCsvLine(lines[0]!).map(norm);
  const rollIdx = header.findIndex((h) => ["rollno", "rollnumber", "roll", "regno", "registrationno", "id", "studentid"].includes(h));
  const nameIdx = header.findIndex((h) => ["name", "studentname", "fullname"].includes(h));
  const sectionIdx = header.findIndex((h) => ["section", "class", "group"].includes(h));
  const hasHeader = rollIdx >= 0 && nameIdx >= 0;
  const [r, n, s] = hasHeader ? [rollIdx, nameIdx, sectionIdx] : [0, 1, 2];

  const rows: RosterRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  lines.slice(hasHeader ? 1 : 0).forEach((line, i) => {
    const cells = splitCsvLine(line);
    const rollNo = cells[r]?.trim() ?? "";
    const name = cells[n]?.trim() ?? "";
    const lineNo = i + (hasHeader ? 2 : 1);
    if (!rollNo || !name) {
      errors.push(`Line ${lineNo}: needs both a roll number and a name`);
      return;
    }
    if (seen.has(rollNo)) {
      errors.push(`Line ${lineNo}: roll number ${rollNo} appears twice`);
      return;
    }
    seen.add(rollNo);
    rows.push({ rollNo, name, section: s >= 0 && cells[s] ? cells[s] : undefined });
  });
  return { rows, errors };
}
