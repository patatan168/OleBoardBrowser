import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile(
  "aa.tsx",
  readFileSync(new URL("./AsciiArtText.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const statements = source.statements.filter(
  (node) =>
    (ts.isVariableStatement(node) &&
      node.declarationList.declarations.some((declaration) => declaration.name.getText(source).startsWith("AA_"))) ||
    (ts.isFunctionDeclaration(node) && ["isAsciiArt", "countAsciiArtSymbols"].includes(node.name?.text)),
);
const exports = {};
vm.runInNewContext(
  ts.transpileModule(statements.map((node) => node.getText(source)).join("\n"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { exports },
);
const { isAsciiArt } = exports;

test("通常の80行長文は行配列を作らず除外し、AAの構造判定は維持する", () => {
  const ordinary = Array(80).fill("通常の文章と日本語の折り返しを確認する行です。").join("\n");
  assert.equal(isAsciiArt({ toString: () => ordinary, split: () => assert.fail("通常文を行配列へ展開した") }), false);
  const box = "  ┌────┐\n  │ ／＼ │\n  │ ＼／ │\n  └────┘";
  assert.equal(isAsciiArt(box), true);
  assert.equal(isAsciiArt(Array(6).fill(box).join("\n")), true);
  assert.equal(
    isAsciiArt(
      box
        .split("\n")
        .map((line) => line.repeat(12))
        .join("\n"),
    ),
    true,
  );
  assert.equal(isAsciiArt(`本文の前です。\n${box}\n本文の後です。`), true);
  assert.equal(isAsciiArt("括弧（通常の文）\n括弧（通常の文）\n括弧（通常の文）"), false);
  assert.equal(isAsciiArt("┌────┐\n└────┘"), false);
});

test("大きなAAも条件を満たす最初の3行で判定し、残りの行配列を作らない", () => {
  const prefix = "  ┌────┐\n  │ ／＼ │\n  └────┘\n";
  const body = prefix + Array(10000).fill("  │ ＼／ │").join("\n");
  let visited = 0;
  assert.equal(
    isAsciiArt({
      length: body.length,
      toString: () => body,
      indexOf: (separator, start) => {
        visited += 1;
        assert.ok(start < prefix.length);
        return body.indexOf(separator, start);
      },
      slice: (start, end) => body.slice(start, end),
      split: () => assert.fail("AA全体を行配列へ展開した"),
    }),
    true,
  );
  assert.equal(visited, 3);
});

test("記号数の境界・空行・インデントを含む5000本文で従来のAA判定と一致する", () => {
  const distinctive = /[＿￣─━│┃┌┐└┘├┤┬┴┼＼∧∨ω∀Дд彡ﾉヽ＜＞≡]/g;
  const symbols = /[＿￣─━│┃┌┐└┘├┤┬┴┼＼／∧∨ω∀Дд彡ﾉヽ（）()＜＞≡=|\\]/g;
  const legacy = (body) => {
    const lines = body.split("\n").filter((line) => line.trim().length > 0);
    const symbolCount = body.match(symbols)?.length ?? 0;
    const distinctiveCount = body.match(distinctive)?.length ?? 0;
    if (lines.length < 3) return false;
    let structured = 0,
      distinctiveLines = 0,
      alignedLines = 0;
    for (const line of lines) {
      const count = line.match(symbols)?.length ?? 0;
      const special = line.match(distinctive)?.length ?? 0;
      const aligned = /^[\t 　\u00a0]{2,}\S/.test(line) || /\S[\t 　\u00a0]{2,}\S/.test(line);
      if (special > 0) distinctiveLines += 1;
      if (aligned) alignedLines += 1;
      if (special >= 2 || (aligned && special >= 1 && count >= 2)) structured += 1;
    }
    return (
      symbolCount >= 8 &&
      distinctiveCount >= 4 &&
      distinctiveLines >= 2 &&
      structured >= 2 &&
      (alignedLines >= 2 || distinctiveCount >= 8)
    );
  };
  const lines = [
    "",
    "通常文",
    "  a  b",
    "┌─┐",
    "  │ ／＼ │",
    "  ∧ x",
    "─x  y",
    "（()）|",
    "\t\t彡 a",
    "─",
    "\u00a0\u00a0─|",
    "  ┌────┐",
  ];
  let seed = 17;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let i = 0; i < 5000; i += 1) {
    const body = Array.from({ length: next() % 9 }, () => lines[next() % lines.length]).join("\n");
    assert.equal(isAsciiArt(body), legacy(body), body);
  }
});
