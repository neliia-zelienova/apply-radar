import { describe, expect, it } from "vitest";
import { decodeText, parseCsv, toCsv } from "./csv";

describe("parseCsv", () => {
  it("reads quoted cells with commas, quotes and line breaks", () => {
    expect(parseCsv('a,b,c\r\n"x, y","say ""hi""","line 1\nline 2"\r\n')).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "line 1\nline 2"],
    ]);
  });

  it("drops the BOM and empty lines, and keeps empty cells", () => {
    expect(parseCsv("﻿a,b\n\n1,\n,,\n")).toEqual([
      ["a", "b"],
      ["1", ""],
    ]);
  });

  it("reads semicolon and tab files (Excel in many locales)", () => {
    expect(parseCsv("Company;Status\nNorthwind;Offer, maybe")).toEqual([
      ["Company", "Status"],
      ["Northwind", "Offer, maybe"],
    ]);
    expect(parseCsv("Company\tStatus\nNorthwind\tApplied")).toEqual([
      ["Company", "Status"],
      ["Northwind", "Applied"],
    ]);
  });

  it("reads a last line without a line break, and old Mac line ends", () => {
    expect(parseCsv("a\rb")).toEqual([["a"], ["b"]]);
  });

  it("removes the formula guard", () => {
    expect(parseCsv("x\n'=1+1\n\"'- a note\"")).toEqual([["x"], ["=1+1"], ["- a note"]]);
  });
});

describe("toCsv", () => {
  it("starts with a BOM, uses CRLF and quotes what needs it", () => {
    expect(toCsv([["a", "b, c"], ['say "hi"', "two\nlines"]])).toBe(
      '﻿a,"b, c"\r\n"say ""hi""","two\nlines"\r\n',
    );
  });

  it("guards cells a spreadsheet would run as a formula", () => {
    const csv = toCsv([["=HYPERLINK(\"x\")", "+1", "-note", "@sum", "fine"]]);
    expect(csv).toBe('﻿"\'=HYPERLINK(""x"")",\'+1,\'-note,\'@sum,fine\r\n');
  });

  it("round-trips anything", () => {
    const rows = [
      ["Company", "Notes"],
      ["Ünïcødé ☕", "=risky, \"quoted\"\nnext line"],
      [" padded ", ""],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe("decodeText", () => {
  const utf8 = new TextEncoder().encode("Company\nSociété Générale");

  it("reads UTF-8, with or without a BOM", () => {
    expect(decodeText(utf8)).toBe("Company\nSociété Générale");
    // The decoder drops the BOM itself.
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]))).toBe("Company\nSociété Générale");
  });

  it("reads Excel's default CSV (Windows-1252) without garbling accents", () => {
    // "Société €" in Windows-1252: é is 0xE9, € is 0x80.
    const cp1252 = new Uint8Array([0x53, 0x6f, 0x63, 0x69, 0xe9, 0x74, 0xe9, 0x20, 0x80]);
    expect(decodeText(cp1252)).toBe("Société €");
  });

  it("maps every Windows-1252 special byte, whatever the Node version", () => {
    // Curly quotes, dashes, Œ, Ÿ: the 0x80–0x9F range that ISO-8859-1 lacks.
    const bytes = new Uint8Array([0x93, 0x51, 0x94, 0x20, 0x96, 0x20, 0x97, 0x20, 0x8c, 0x9f, 0x20, 0x99, 0xff]);
    expect(decodeText(bytes)).toBe("\u201cQ\u201d \u2013 \u2014 \u0152\u0178 \u2122\u00ff");
  });

  it("reads UTF-16 with a BOM (Excel's Unicode Text)", () => {
    const text = "Company\tStatus\nCafé\tOffer";
    const le = new Uint8Array(2 + text.length * 2);
    le.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) {
      le[2 + i * 2] = text.charCodeAt(i) & 0xff;
      le[3 + i * 2] = text.charCodeAt(i) >> 8;
    }
    expect(parseCsv(decodeText(le))).toEqual([["Company", "Status"], ["Café", "Offer"]]);
  });
});
