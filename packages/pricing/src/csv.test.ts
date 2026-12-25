import { describe, expect, it } from "vitest";

import {
  exportPaperCsv,
  importPaperCsv,
  PAPER_CSV_HEADER,
  parsePaperCsv,
  PricingCsvError,
} from "./csv";
import { placeholderPriceList, PLACEHOLDER_SIZE_KEYS } from "./seed";

const HEADER = PAPER_CSV_HEADER.join(",");

describe("paper CSV export/import", () => {
  it("round-trips the paper grid including spread overrides and quoting", () => {
    const list = placeholderPriceList(["a4"]);
    list.papers[0]!.name = 'Matte "Signature", 170';
    const csv = exportPaperCsv(list);
    expect(csv).toContain('"Matte ""Signature"", 170"');
    const imported = importPaperCsv(csv, list);
    expect(imported).toEqual(list);
    expect(parsePaperCsv(csv)).toEqual(list.papers);
  });

  it("exports papers with no sizes and parses them back", () => {
    const list = placeholderPriceList(["a4"]);
    list.papers.push({
      key: "unpriced",
      name: "Unpriced paper",
      gsm: 120,
      active: false,
      sortOrder: 100,
      prices: {},
    });
    const csv = exportPaperCsv(list);
    expect(csv).toContain("unpriced,Unpriced paper,120,100,false,,,");
    expect(importPaperCsv(csv, list)).toEqual(list);
  });

  it("ignores blank lines and leading BOM, and handles CRLF", () => {
    const csv = [
      `\uFEFF${HEADER}`,
      "matte,Matte,170,10,true,a4,1800,",
      "",
      "glossy,Glossy,170,20,true,a4,2000,4000",
      "",
    ].join("\r\n");
    expect(parsePaperCsv(csv)).toEqual([
      {
        key: "matte",
        name: "Matte",
        gsm: 170,
        active: true,
        sortOrder: 10,
        prices: { a4: { sheetMinor: 1800, spreadMinor: null } },
      },
      {
        key: "glossy",
        name: "Glossy",
        gsm: 170,
        active: true,
        sortOrder: 20,
        prices: { a4: { sheetMinor: 2000, spreadMinor: 4000 } },
      },
    ]);
  });

  it("rejects invalid CSV shapes and values with structured issues", () => {
    expect(() => parsePaperCsv("")).toThrow(PricingCsvError);
    expect(() => parsePaperCsv("a,b,c")).toThrowError(/header/i);
    expect(() => parsePaperCsv(`${HEADER}\n"unterminated`)).toThrowError(/unterminated/i);
    expect(() => parsePaperCsv(`${HEADER}\nmatte,Matte`)).toThrowError(/columns/i);

    const invalidRows = [
      `${HEADER}\nBADKEY,Matte,170,10,true,a4,1800,`,
      `${HEADER}\nmatte,,170,10,true,a4,1800,`,
      `${HEADER}\nmatte,Matte,10,10,true,a4,1800,`,
      `${HEADER}\nmatte,Matte,170,-1,true,a4,1800,`,
      `${HEADER}\nmatte,Matte,170,10,yes,a4,1800,`,
      `${HEADER}\nmatte,Matte,170,10,true,a4,`,
      `${HEADER}\nmatte,Matte,170,10,true,a4,1.5,`,
      `${HEADER}\nmatte,Matte,170,10,true,a4,1800,abc`,
      `${HEADER}\nmatte,Matte,170,10,true,,1800,`,
      `${HEADER}\nmatte,Matte,170,10,true,a4,1800,`,
    ];
    for (const csv of invalidRows.slice(0, -1)) {
      expect(() => parsePaperCsv(csv)).toThrow(PricingCsvError);
    }
    expect(() => parsePaperCsv(`${HEADER}\n${"a".repeat(65)},Matte,170,10,true,a4,1800,`)).toThrow(
      PricingCsvError,
    );
    expect(() =>
      parsePaperCsv(`${HEADER}\nmatte,Matte,170,10,true,${"s".repeat(65)},1800,`),
    ).toThrow(/size key/i);

    expect(() =>
      parsePaperCsv(
        `${HEADER}\nmatte,Matte,170,10,true,a4,1800,\nmatte,Other,170,10,true,a4,1900,`,
      ),
    ).toThrowError(/inconsistent/i);
    expect(() =>
      parsePaperCsv(
        `${HEADER}\nmatte,Matte,170,10,true,a4,1800,\nmatte,Matte,170,10,true,a4,1900,`,
      ),
    ).toThrowError(/duplicate/i);
  });

  it("supports blank price fields on a duplicate paper row", () => {
    const rows = parsePaperCsv(
      `${HEADER}\nmatte,Matte,170,10,true,,,\nmatte,Matte,170,10,true,a4,1800,`,
    );
    expect(rows).toEqual([
      {
        key: "matte",
        name: "Matte",
        gsm: 170,
        active: true,
        sortOrder: 10,
        prices: { a4: { sheetMinor: 1800, spreadMinor: null } },
      },
    ]);
  });

  it("validates the resulting document against the base price list", () => {
    const list = placeholderPriceList(["a4"]);
    const csv = `${HEADER}\n"bad key",Matte,170,10,true,a4,1800,`;
    expect(() => importPaperCsv(csv, list)).toThrow(PricingCsvError);
    const emptyHeaderOnly = `${HEADER}\n`;
    expect(parsePaperCsv(emptyHeaderOnly)).toEqual([]);
    expect(() => importPaperCsv(emptyHeaderOnly, list)).toThrow(PricingCsvError);
    const withUnknownTopLevel = {
      ...list,
      unexpected: true,
    } as unknown as typeof list;
    try {
      importPaperCsv(exportPaperCsv(list), withUnknownTopLevel);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PricingCsvError);
      const issues = (error as PricingCsvError).issues;
      expect(issues.some((issue) => issue.path === "csv")).toBe(true);
    }
    expect(PLACEHOLDER_SIZE_KEYS).toContain("a4");
  });

  it("reports field-level issues for malformed rows", () => {
    try {
      parsePaperCsv(
        `${HEADER}\nmatte,Matte,170,10,true,a4,1800,10\nmatte,Matte,170,10,true,a4,1800,20\n`,
      );
    } catch (error) {
      expect(error).toBeInstanceOf(PricingCsvError);
      const issues = (error as PricingCsvError).issues;
      expect(issues.some((issue) => issue.code === "csv_duplicate_size")).toBe(true);
    }
  });
});
