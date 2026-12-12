import assert from "node:assert/strict";
import test from "node:test";
import { createPostUserAgent } from "./postUserAgent.ts";

test("Androidは機種名ごとに異なる投稿UAを作る", () => {
  const pixel = createPostUserAgent("android", "16", "Pixel 9");
  const galaxy = createPostUserAgent("android", "15", "SM-S938B");

  assert.equal(pixel, "Monazilla/1.00 (OleBoardBrowser; Linux; Android 16; Pixel 9)");
  assert.equal(galaxy, "Monazilla/1.00 (OleBoardBrowser; Linux; Android 15; SM-S938B)");
  assert.notEqual(pixel, galaxy);
});

test("iOSはOSバージョンと内部機種IDをMonazilla UAへ含める", () => {
  assert.equal(
    createPostUserAgent("ios", "18.6", "iPhone17,2"),
    "Monazilla/1.00 (OleBoardBrowser; iPhone; CPU iPhone OS 18_6 like Mac OS X; iPhone17,2)",
  );
});

test("機種不明でもOS形式を維持し、危険な区切り文字を除去する", () => {
  assert.equal(createPostUserAgent("android", null, null), "Monazilla/1.00 (OleBoardBrowser; Linux; Android)");
  assert.equal(
    createPostUserAgent("android", "16\nInjected", "Pixel 9; Test"),
    "Monazilla/1.00 (OleBoardBrowser; Linux; Android 16Injected; Pixel 9 Test)",
  );
  assert.equal(createPostUserAgent("web", "16", "Pixel 9"), "Monazilla/1.00 (OleBoardBrowser/1.0)");
});
