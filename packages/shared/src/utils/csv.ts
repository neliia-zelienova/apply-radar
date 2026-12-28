/**
 * Plain CSV reading and writing (RFC 4180), with what spreadsheets add on top:
 * a UTF-8 BOM, `;` or tab instead of `,` (Excel in many European locales), and
 * line breaks inside quoted cells.
 */

const BOM = "﻿";

/**
 * A file's text, whatever Excel saved it as: UTF-8 (with or without a BOM),
 * UTF-16 with a BOM ("Unicode Text"), or else Windows-1252, the default
 * "CSV (Comma delimited)" on Windows, where UTF-8 would garble accents.
 */
export const decodeText = (bytes: ArrayBuffer | Uint8Array): string => {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
};

/** Cells starting with these run as formulas in Excel and Google Sheets. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * The separator a file uses: whichever of `,` `;` and tab appears most in its
 * first line (outside quotes). Comma when there's none.
 */
const detectDelimiter = (text: string): string => {
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "\n" || char === "\r")) break;
    else if (!quoted && char in counts) counts[char]++;
  }
  return Object.entries(counts).reduce((best, entry) => (entry[1] > best[1] ? entry : best), [",", 0])[0];
};

/**
 * Rows of cells from CSV text. Rows that are completely empty are dropped.
 * A spreadsheet's formula guard (a `'` before `=`, `+`, `-`, `@`) is removed again.
 */
export const parseCsv = (input: string): string[][] => {
  const text = input.startsWith(BOM) ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  const endCell = () => {
    row.push(/^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === delimiter) endCell();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
};

/** One cell: quoted when needed, with a `'` before anything a spreadsheet would run as a formula. */
const toCell = (value: string): string => {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n;\t]/.test(safe) || safe !== safe.trim() ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * CSV text for rows of cells: comma-separated, CRLF line ends and a BOM, so
 * Excel opens it with the right characters.
 */
export const toCsv = (rows: string[][]): string =>
  BOM + rows.map((row) => row.map(toCell).join(",")).join("\r\n") + "\r\n";
