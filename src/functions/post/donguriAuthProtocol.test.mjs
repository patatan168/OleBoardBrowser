import assert from "node:assert/strict";
import test from "node:test";
import { isDonguriLoginPage, parseDonguriAccountLabel, parseDonguriAuthError } from "./donguriAuthProtocol.ts";

test("現行どんぐり公式画面のログインフォームを判定する", () => {
  assert.equal(
    isDonguriLoginPage('<form method="post" action="/login"><input name="email"><input name="password"></form>'),
    true,
  );
  assert.equal(isDonguriLoginPage("<main>どんぐり基地</main>"), false);
});

test("どんぐり基地からアカウント種別を取得する", () => {
  assert.equal(parseDonguriAccountLabel("<div>利用者</div><div>警備員● Lv.42</div>"), "警備員● Lv.42");
  assert.equal(parseDonguriAccountLabel("<div>ハンター Lv.10</div>"), "ハンター Lv.10");
});

test("認証失敗応答から制御文字を除いた案内を作る", () => {
  assert.equal(
    parseDonguriAuthError("NG<>メールアドレスまたはパスワードを確認してください。"),
    "メールアドレスまたはパスワードを確認してください。",
  );
});
