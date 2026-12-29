import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

for (const os of ["android", "web"]) {
  test(`${os} のどんぐり認証は302のCookieを状態確認へ渡し、ログアウト後も投稿確認Cookieを残す`, async () => {
    const web = os === "web";
    let stored = "sid=fixture";
    const calls = [];
    const auth = loadProjectModule(
      new URL("./donguriAuth.ts", import.meta.url),
      {
        "react-native": { Platform: { OS: os } },
        "@/functions/common/sensitiveStorage": {
          loadSensitiveValue: async () => stored,
          saveSensitiveValue: async (_, value) => {
            stored = value;
          },
          deleteSensitiveValue: async () => {
            stored = "";
          },
        },
      },
      {
        URLSearchParams,
        fetch: async (url, options) => {
          calls.push({ url, ...options });
          return calls.length === 2
            ? new Response("<p>警備員 fixture</p>")
            : new Response(null, {
                status: 302,
                headers: {
                  [web ? "x-ore-set-cookie" : "set-cookie"]: "acorn=test; Path=/",
                  [web ? "x-ore-location" : "location"]: "/",
                },
              });
        },
      },
    );
    const status = await auth.loginDonguri("example@example.invalid", "fixture");
    assert.equal(status.loggedIn, true);
    assert.equal(status.accountLabel, "警備員 fixture");
    assert.equal(calls[0].redirect, web ? "follow" : "manual");
    assert.equal(calls[1].redirect, undefined);
    assert.equal(calls[1].headers[web ? "X-Ore-Cookie" : "Cookie"], "sid=fixture; acorn=test");
    await auth.logoutDonguri();
    assert.equal(calls[2].redirect, web ? "follow" : "manual");
    assert.equal(stored, "sid=fixture");
  });
}
