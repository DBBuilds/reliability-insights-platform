// @vitest-environment node
import { readFileSync } from "node:fs";

// Read from disk: Vitest replaces CSS imports, `?raw` included, with an empty string.
const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
const root = rules.slice(rules.indexOf(":root {"), rules.indexOf("}", rules.indexOf(":root {")) + 1);
const rest = rules.replace(root, "");
// Declarations from inside each rule's braces, so a pseudo-class colon (`a:hover { ... }`) is never read as one.
const declarationsIn = (sheet: string) =>
  [...sheet.matchAll(/\{([^{}]*)\}/g)].flatMap(([, body]) =>
    (body as string)
      .split(";")
      .filter((d) => d.includes(":"))
      .map((d) => ({ prop: d.slice(0, d.indexOf(":")).trim(), value: d.slice(d.indexOf(":") + 1).trim() })),
  );
const declarations = declarationsIn(rest);

test("the parser reads declarations after a pseudo-class selector", () => {
  expect(declarationsIn(".x:hover { margin: 5px; color: red }")).toEqual([
    { prop: "margin", value: "5px" },
    { prop: "color", value: "red" },
  ]);
});

test("the stylesheet was read", () => {
  expect(declarations.length).toBeGreaterThan(50);
});

test("spacing, type sizes, and corner radii use the scales in :root", () => {
  const scaled = /^(margin|padding|gap|row-gap|column-gap|font-size|border-radius)(-|$)/;
  const literal = declarations.filter((d) => scaled.test(d.prop) && /\d(px|rem|em)\b/.test(d.value));
  expect(literal).toEqual([]);
});

test("stacking order uses the z-index tokens", () => {
  expect(declarations.filter((d) => d.prop === "z-index" && !d.value.startsWith("var(--z-"))).toEqual([]);
});

test("colors are tokens: no hex or rgb() outside :root", () => {
  expect(declarations.filter((d) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(d.value))).toEqual([]);
});

test("every color token has a dark value or is meant to be the same in both themes", () => {
  const colors = [...root.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].filter(([, , v]) => v?.includes("#"));
  const same = ["--warning", "--serious", "--critical"]; // status hues, validated in both modes
  expect(colors.filter(([, name, v]) => !v?.startsWith("light-dark(") && !same.includes(name as string))).toEqual([]);
});
