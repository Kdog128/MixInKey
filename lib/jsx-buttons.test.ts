/**
 * Every <button> in the app says what it is. A button without `type` is a
 * submit button, so one inside a form (the Dig brief, which creates a gig and
 * starts paid research) submits it when clicked or activated.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? tsxFiles(path) : path.endsWith(".tsx") ? [path] : [];
  });
}

function untypedButtons(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === "button") {
      const typed = node.attributes.properties.some((a) => ts.isJsxSpreadAttribute(a) || a.name.getText() === "type");
      if (!typed) found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("buttons", () => {
  it("every <button> in components/ and app/ declares its type, so none submits a form by accident", () => {
    expect(["components", "app"].flatMap(tsxFiles).flatMap(untypedButtons)).toEqual([]);
  });
});
