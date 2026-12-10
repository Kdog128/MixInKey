import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "@/lib/export/csv";

describe("toCsv", () => {
  it("writes CRLF records and quotes only what needs it", () => {
    expect(toCsv([["a", "b c", ""], ['say "hi"', "x,y", "two\nlines"], [" lead", "trail ", "\r"]])).toBe(
      'a,b c,\r\n"say ""hi""","x,y","two\nlines"\r\n" lead","trail ","\'\r"\r\n'
    );
    expect(toCsv([])).toBe("");
  });

  it.each([
    ["=SUM(A1:A9)", "'=SUM(A1:A9)"],
    ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
    ["-2+3", "'-2+3"],
    ["@SUM(1)", "'@SUM(1)"],
    ["\t=1", "'\t=1"],
    ['=HYPERLINK("http://evil")', `"'=HYPERLINK(""http://evil"")"`],
    ["\n=1+1", `"'\n=1+1"`],
    [" =1+1", "' =1+1"],
    ["\u00a0@SUM(1)", "'\u00a0@SUM(1)"],
    ['\uFF1DHYPERLINK("http://evil")', `"'\uFF1DHYPERLINK(""http://evil"")"`],
    ["\uFF0B1", "'\uFF0B1"],
    ["\uFF0D1", "'\uFF0D1"],
    ["\uFF20SUM(1)", "'\uFF20SUM(1)"],
    ["-3", "-3"],
    ["-12.5", "-12.5"],
    ["+4", "+4"],
    ["-.5", "-.5"],
    ["Café - 東京 🔥", "Café - 東京 🔥"],
  ])("guards %j against formula injection → %s", (value, written) => {
    expect(toCsv([[value]])).toBe(`${written}\r\n`);
  });
});

describe("parseCsv", () => {
  it("reads quoted fields with commas, doubled quotes and line breaks", () => {
    expect(parseCsv('a,"b,c","say ""hi""","two\r\nlines",""\r\nx,,z\r\n')).toEqual([
      ["a", "b,c", 'say "hi"', "two\r\nlines", ""],
      ["x", "", "z"],
    ]);
  });

  it("accepts LF and CR records, no final line break, a byte-order mark and blank fields", () => {
    expect(parseCsv("\uFEFFh1,h2\nv1,v2\rlast,")).toEqual([["h1", "h2"], ["v1", "v2"], ["last", ""]]);
    expect(parseCsv("")).toEqual([]);
    expect(parseCsv('""')).toEqual([[""]]);
    expect(parseCsv("a\r\n\r\nb")).toEqual([["a"], [""], ["b"]]);
  });

  it("keeps a quote inside an unquoted field as text", () => {
    expect(parseCsv('12" vinyl,ok')).toEqual([['12" vinyl', "ok"]]);
  });

  it("reads back everything toCsv writes", () => {
    const rows = [
      ["Position", "Title", "Note"],
      ["1", `Night <Bus> & "Quoted", 'Single'`, "line\nbreak\r\nand\rcr"],
      ["2", "  spaced  ", ""],
      ["3", "Ólafur Arnalds · Café · 東京 · 🔥", "-7"],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
    expect(parseCsv(toCsv([["=1+1", "@x"]]))).toEqual([["'=1+1", "'@x"]]);
  });
});
