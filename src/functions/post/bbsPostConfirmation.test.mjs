import assert from "node:assert/strict";
import test from "node:test";
import { createBbsCookieConfirmationFields } from "./bbsPostConfirmation.ts";

const originalFields = {
  bbs: "software",
  key: "1234567890",
  FROM: "名無しさん",
  mail: "sage",
  MESSAGE: "本文",
  submit: "書き込む",
  time: "100",
};

test("5chのCookie確認フォームを承諾付きの再送フィールドへ変換する", () => {
  const fields = createBbsCookieConfirmationFields(
    `<!-- _X:cookie -->
      <form>
        <input type="hidden" name="suka" value="pontan">
        <input value="上記全てを承諾して書き込む" name="submit" type="submit">
      </form>`,
    originalFields,
  );

  assert.deepEqual(fields, {
    ...originalFields,
    suka: "pontan",
    submit: "上記全てを承諾して書き込む",
  });
});

test("確認フォームのHTML文字参照と追加hidden値を引き継ぐ", () => {
  const fields = createBbsCookieConfirmationFields(
    `<!--2ch_X:cookie-->
      <input type='hidden' name='token' value='a&amp;b'>
      <input type='submit' name='submit' value='同意して書き込む'>`,
    originalFields,
  );

  assert.equal(fields?.token, "a&b");
  assert.equal(fields?.submit, "同意して書き込む");
});

test("Cookie確認マーカーのない通常応答は再送しない", () => {
  assert.equal(createBbsCookieConfirmationFields("<!-- _X:error -->", originalFields), null);
  assert.equal(createBbsCookieConfirmationFields("<title>書きこみました。</title>", originalFields), null);
});
