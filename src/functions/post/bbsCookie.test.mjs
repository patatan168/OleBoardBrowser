import assert from "node:assert/strict";
import test from "node:test";
import {
  getBbsCookieStorageKey,
  getBbsCookieValue,
  mergeBbsCookies,
  mergeBbsSetCookieHeaders,
  removeBbsCookie,
} from "./bbsCookie.ts";
import { formatDonguriPostMessage, isDonguriPostRetryRequired } from "./donguriPost.ts";

test("5chの各投稿サーバーは同じCookie保存先を使う", () => {
  for (const host of ["kes.5ch.net", "medaka.5ch.net", "kes.5ch.io", "donguri.5ch.io:443"]) {
    assert.equal(getBbsCookieStorageKey(new URL(`https://${host}/`)), "bbs-cookie-v1:5ch.net");
  }
  assert.equal(getBbsCookieStorageKey(new URL("https://bbs.jpnkn.com/")), "bbs-cookie-v1:bbs.jpnkn.com");
  assert.equal(getBbsCookieStorageKey(new URL("http://kes.5ch.io/")), "bbs-cookie-v1:http://kes.5ch.io");
  assert.equal(getBbsCookieStorageKey(new URL("https://kes.5ch.io:8443/")), "bbs-cookie-v1:kes.5ch.io:8443");
});

test("ログアウト時はacornだけを削除して投稿確認Cookieを維持する", () => {
  const cookie = "MonaTicket=keep; acorn=login-token; sid=keep-too";

  assert.equal(getBbsCookieValue(cookie, "acorn"), "login-token");
  assert.equal(removeBbsCookie(cookie, "acorn"), "MonaTicket=keep; sid=keep-too");
});

test("どんぐりCookieの更新時に既存Cookieを失わない", () => {
  assert.equal(
    mergeBbsCookies("sid=old; acorn=old", "acorn=new; Path=/; HttpOnly, nonce=next; Path=/"),
    "sid=old; acorn=new; nonce=next",
  );
});

test("Expires内のカンマをCookie区切りと誤認せず、失効指定を削除する", () => {
  assert.equal(
    mergeBbsCookies(
      "sid=keep; acorn=old",
      "acorn=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/, sid=new; Path=/",
      Date.UTC(2026, 7, 10),
    ),
    "sid=new",
  );
});

test("複数のSet-CookieからMonaTicketとどんぐりを同時に保存する", () => {
  assert.equal(
    mergeBbsSetCookieHeaders("sid=keep", [
      "MonaTicket=next; Expires=Thu, 22 Jan 2027 00:00:00 GMT; Path=/; Domain=.5ch.net",
      "acorn=grow; Path=/; Domain=.5ch.net",
    ]),
    "sid=keep; MonaTicket=next; acorn=grow",
  );
});

test("どんぐりのレベル不足と枯れを再投稿案内へ変換する", () => {
  assert.match(formatDonguriPostMessage("ERROR！どんぐりレベルが足りません [Lv.0 required:1]"), /必要レベル/u);
  assert.match(formatDonguriPostMessage("どんぐりが枯れてしまいました"), /もう一度「投稿」/u);
  assert.equal(isDonguriPostRetryRequired("どんぐりを埋めました"), true);
  assert.equal(isDonguriPostRetryRequired("投稿を受け付けました"), false);
  assert.equal(formatDonguriPostMessage("通常の投稿エラー"), "通常の投稿エラー");
});

test("どんぐりCookieの期限切れはログイン設定へ案内する", () => {
  assert.match(
    formatDonguriPostMessage("ERROR: どんぐりCookieが有効期限切れです。どんぐりシステムにログインしてください。"),
    /「設定」→「どんぐり」/u,
  );
});
