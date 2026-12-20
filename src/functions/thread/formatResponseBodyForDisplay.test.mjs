import assert from "node:assert/strict";
import test from "node:test";
import { formatResponseBodyForDisplay } from "./formatResponseBodyForDisplay.ts";

test("長い行中空白と対象外の空白は維持し、行末の指定文字だけを取り除く", () => {
  const middle = "　".repeat(50000);
  const body = `A${middle}B \t\r\u00a0　\n  \nC\u2003  \n`;
  const settings = {
    collapseLargeResponseBlankLineRuns: false,
    trimResponseTrailingBlankLines: false,
    trimResponseLineEndWhitespace: true,
  };
  assert.equal(formatResponseBodyForDisplay(body, settings, false), `A${middle}B\n\nC\u2003\n`);
  assert.equal(formatResponseBodyForDisplay(body, { ...settings, trimResponseLineEndWhitespace: false }, true), body);
});

test("空行圧縮は3行以上だけに適用し、AAでは行数を維持する", () => {
  const settings = {
    collapseLargeResponseBlankLineRuns: true,
    trimResponseTrailingBlankLines: true,
    trimResponseLineEndWhitespace: false,
  };
  const body = "A \n \n　\n\t\nB\n　\n \nC\n　\n";
  assert.equal(formatResponseBodyForDisplay(body, settings, false), "A \n\nB\n　\n \nC");
  settings.trimResponseLineEndWhitespace = true;
  assert.equal(formatResponseBodyForDisplay(body, settings, false), "A\n\nB\n\n\nC");
  assert.equal(formatResponseBodyForDisplay(body, settings, true), "A\n\n\n\nB\n\n\nC");
});
