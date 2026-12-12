import assert from "node:assert/strict";
import test from "node:test";
import {
  createHaruhiPostRequest,
  getHaruhiOfficialPostUrl,
  isHaruhiPostAcceptedRedirect,
  isTrustedHaruhiAuthMessage,
} from "./haruhi.ts";

test("認証通知は開始URLと同じHTTPS公式オリジンからだけ受け付ける", () => {
  const auth = "https://haruhix.com/test/auth.php";
  assert.equal(isTrustedHaruhiAuthMessage("https://haruhix.com/test/auth.php?done=1", auth), true);
  for (const source of [
    "https://attacker.test/",
    "https://haruhix.com.attacker.test/",
    "http://haruhix.com/",
    "https://haruhix.com:8443/",
    "https://user:pass@haruhix.com/",
    "https://www.haruhix.com/",
    "about:blank",
    "invalid",
  ])
    assert.equal(isTrustedHaruhiAuthMessage(source, auth), false, source);
  assert.equal(isTrustedHaruhiAuthMessage(auth, "https://attacker.test/"), false);
});

test("公式ホスト名でも平文HTTP・認証情報付き・別ポートへ投稿情報を渡さない", () => {
  for (const origin of ["http://haruhix.com", "https://haruhix.com:8443", "https://user:pass@haruhix.com"]) {
    assert.equal(getHaruhiOfficialPostUrl(`${origin}/board/`), null);
    assert.equal(getHaruhiOfficialPostUrl("https://haruhix.com/board/", `${origin}/test/read.cgi/board/123/`), null);
  }
});

test("はるひ板は投稿成功時の302だけを受付済みリダイレクトとして扱う", () => {
  assert.equal(isHaruhiPostAcceptedRedirect(302), true);
  for (const status of [200, 301, 303, 307, 308, 400, 500]) {
    assert.equal(isHaruhiPostAcceptedRedirect(status), false);
  }
});

test("はるひ板の互換スレッドURLを公式ハッシュURLへ変換する", () => {
  assert.equal(
    getHaruhiOfficialPostUrl(
      "https://haruhix.com/mousindetano/",
      "https://haruhix.com/test/read.cgi/mousindetano/1786200101/",
    ),
    "https://haruhix.com/#mousindetano/1786200101/",
  );
});

test("はるひ板の新規スレッド作成画面を返す", () => {
  assert.equal(
    getHaruhiOfficialPostUrl("https://haruhix.com/mousindetano/"),
    "https://haruhix.com/test/createthread.php?bbs=mousindetano",
  );
});

test("別掲示板や板が異なるスレッドには適用しない", () => {
  assert.equal(getHaruhiOfficialPostUrl("https://bbs.jpnkn.com/develop/"), null);
  assert.equal(
    getHaruhiOfficialPostUrl(
      "https://haruhix.com/mousindetano/",
      "https://haruhix.com/test/read.cgi/other/1786200101/",
    ),
    null,
  );
});

test("はるひ板の返信をpost-v2.php用UTF-8フィールドへ変換する", () => {
  assert.deepEqual(
    createHaruhiPostRequest({
      boardUrl: "https://haruhix.com/mousindetano/",
      threadUrl: "https://haruhix.com/test/read.cgi/mousindetano/1786200101/",
      name: "名前",
      mail: "sage",
      message: "本文",
    }),
    {
      endpoint: "https://haruhix.com/test/post-v2.php",
      authUrl: "https://haruhix.com/test/auth.php",
      referer: "https://haruhix.com/#mousindetano/1786200101/",
      fields: {
        name: "名前",
        mail: "sage",
        comment: "本文",
        board: "mousindetano",
        thread: "1786200101",
        submit: "新規投稿",
      },
    },
  );
});

test("はるひ板の新規スレッドをpost-v2.php用フィールドへ変換する", () => {
  const request = createHaruhiPostRequest({
    boardUrl: "https://haruhix.com/mousindetano/",
    subject: "スレッドタイトル",
    name: "",
    mail: "",
    message: "本文",
  });

  assert.equal(request?.fields.title, "スレッドタイトル");
  assert.equal(request?.fields.thread, undefined);
});
