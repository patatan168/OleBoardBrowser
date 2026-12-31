import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import {
  ADAPTIVE_THUMBNAIL_READING_BOOST,
  canDownscaleYouTubePoster,
  getAdaptiveThumbnailScale,
  getAdaptiveThumbnailZoom,
  getStableThumbnailDimensions,
  getThumbnailZoomLayout,
  getYouTubePosterUrl,
  hasPathExtension,
  isYouTubePlaceholder,
  isYouTubeThumbnailUrl,
  MIN_ADAPTIVE_THUMBNAIL_SCALE,
} from "./thumbnailFit.ts";

test("再デコードで丸められた寸法が交互に返っても同じ画像の描画位置は変わらない", () => {
  const first = getStableThumbnailDimensions(null, "image", 203, 361);
  const initialLayout = getThumbnailZoomLayout(200, 130, getAdaptiveThumbnailZoom(first.width, first.height, 200, 130));
  let current = first;
  for (const [width, height] of [
    [312, 555],
    [313, 555],
    [312, 555],
    [203, 361],
  ]) {
    current = getStableThumbnailDimensions(current, "image", width, height);
    assert.equal(current, first);
    assert.deepEqual(
      getThumbnailZoomLayout(200, 130, getAdaptiveThumbnailZoom(current.width, current.height, 200, 130)),
      initialLayout,
    );
  }
});

test("URL切替・明示的な再取得では寸法を更新し、不正寸法では確定しない", () => {
  const first = getStableThumbnailDimensions(null, "a", 203, 361);
  assert.deepEqual(getStableThumbnailDimensions(first, "b", 640, 480), { url: "b", width: 640, height: 480 });
  assert.deepEqual(getStableThumbnailDimensions(null, "a", 640, 480), { url: "a", width: 640, height: 480 });
  for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(getStableThumbnailDimensions(null, "a", invalid, 100), null);
    assert.equal(getStableThumbnailDimensions(first, "b", 100, invalid), null);
    assert.equal(getStableThumbnailDimensions(first, "a", invalid, invalid), first);
  }
});

test("動画の代替画像と同じ寸法になり得る小さな枠では縮小デコードしない", () => {
  assert.equal(isYouTubePlaceholder(120, 90), true);
  assert.equal(isYouTubePlaceholder(480, 360), false);
  assert.equal(canDownscaleYouTubePoster(120, 90), false);
  assert.equal(canDownscaleYouTubePoster(120.9, 150), false);
  assert.equal(canDownscaleYouTubePoster(160, 90.9), false);
  assert.equal(canDownscaleYouTubePoster(121, 91), true);
  assert.equal(canDownscaleYouTubePoster(525, 341), true);
});

test("YouTube公式サムネイルだけを100%表示対象として判定する", () => {
  assert.equal(isYouTubeThumbnailUrl("https://youtu.be/abcdefghijk"), true);
  assert.equal(isYouTubeThumbnailUrl("https://youtu.be/abcdefghijk?si=xyz"), true);
  assert.equal(isYouTubeThumbnailUrl("https://www.youtube.com/watch?v=abcdefghijk"), true);
  assert.equal(isYouTubeThumbnailUrl("https://www.youtube.com/live/abcdefghijk"), true);
  assert.equal(isYouTubeThumbnailUrl("https://www.youtube.com/shorts/abcdefghijk"), true);
  assert.equal(isYouTubeThumbnailUrl("https://www.youtube.com/embed/abcdefghijk"), true);
  assert.equal(isYouTubeThumbnailUrl("https://m.youtube.com/shorts/abcdefghijk?feature=share"), true);
  assert.equal(isYouTubeThumbnailUrl("https://img.youtube.com/vi/abcdefghijk/0.jpg"), false);
  assert.equal(isYouTubeThumbnailUrl("https://i.ytimg.com.example.com/vi/abcdefghijk/hqdefault.jpg"), false);
  assert.equal(isYouTubeThumbnailUrl("not-a-url"), false);
});

test("黒帯付きhqdefaultの直接画像も動画リンクと同じ枠いっぱいの表示にする", () => {
  for (const url of [
    "https://i.ytimg.com/vi/xUTESfAWC_s/hqdefault.jpg",
    "https://i.ytimg.com/vi/xUTESfAWC_s/hqdefault.jpg?query=1",
    "https://i2.ytimg.com/vi/xUTESfAWC_s/hqdefault.jpg",
    "https://i.ytimg.com/vi_webp/xUTESfAWC_s/hqdefault.webp",
  ]) {
    assert.equal(isYouTubeThumbnailUrl(url), true, url);
  }
  for (const url of [
    "https://i.ytimg.com/vi/xUTESfAWC_s/maxresdefault.jpg",
    "https://i.ytimg.com/vi/xUTESfAWC_s/mqdefault.jpg",
    "https://example.com/vi/xUTESfAWC_s/hqdefault.jpg",
    "https://i.ytimg.com.example.com/vi/xUTESfAWC_s/hqdefault.jpg",
    "https://i.ytimg.com/other/hqdefault.jpg",
  ]) {
    assert.equal(isYouTubeThumbnailUrl(url), false, url);
  }
});

test("URLパス末尾が拡張子なら縮小補正対象にする", () => {
  assert.equal(hasPathExtension("https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg"), true);
  assert.equal(hasPathExtension("https://i.ytimg.com/vi/abcdefghijk/hqdefault.webp"), true);
  assert.equal(hasPathExtension("https://i.ytimg.com/vi/abcdefghijk/hqdefault"), false);
  assert.equal(hasPathExtension("https://i.ytimg.com/vi/abcdefghijk/hqdefault?name=small"), false);
  assert.equal(hasPathExtension("https://example.com/vi/abcdefghijk/image"), false);
});

test("サムネイル枠と同じ縦横比の画像は従来の大きさで表示する", () => {
  assert.equal(getAdaptiveThumbnailScale(400, 260, 200, 130), 1);
  assert.equal(getAdaptiveThumbnailZoom(400, 260, 200, 130), 1);
});

test("比率差が小さい横画像は全体が収まるまで引いて表示する", () => {
  assert.ok(Math.abs(getAdaptiveThumbnailScale(1600, 900, 200, 130) - 0.8653846153846154) < Number.EPSILON);
  const zoom = getAdaptiveThumbnailZoom(1600, 900, 200, 130);
  assert.ok(zoom > 1 && zoom < 1.025);
});

test("縦長・横長とも比率差が増えるほど全体表示からの拡大倍率が増える", () => {
  for (const taller of [true, false]) {
    let previousZoom = 1;
    for (let shortSide = 100; shortSide >= 1; shortSide -= 1) {
      const zoom = taller
        ? getAdaptiveThumbnailZoom(shortSide, 100, 100, 100)
        : getAdaptiveThumbnailZoom(100, shortSide, 100, 100);
      assert.ok(zoom >= previousZoom);
      assert.ok(zoom * (shortSide / 100) <= 1);
      previousZoom = zoom;
    }
  }
  assert.ok(Math.abs(getAdaptiveThumbnailZoom(100, 75, 100, 100) - 1.055) < 1e-12);
  assert.equal(getAdaptiveThumbnailZoom(100, 50, 100, 100), 1.11);
});

test("縦長側の補正開始・縮小下限・最大補正の境界でも表示倍率が連続する", () => {
  for (const boundary of [100, 60, 50, 37.5]) {
    const boundaryZoom = getAdaptiveThumbnailZoom(boundary, 100, 100, 100);
    for (const width of [boundary - 0.0001, boundary + 0.0001]) {
      assert.ok(Math.abs(getAdaptiveThumbnailZoom(width, 100, 100, 100) - boundaryZoom) < 0.00001);
    }
  }
});

test("少し縦長の画像は全体表示を優先し、かなり縦長になると従来の可読性を保つ", () => {
  assert.equal(getAdaptiveThumbnailZoom(1, 1, 200, 130), 1);
  assert.ok(getAdaptiveThumbnailZoom(4, 5, 200, 130) < 1.04);
  assert.ok(getAdaptiveThumbnailZoom(3, 4, 200, 130) < 1.1);
  assert.ok(Math.abs(getAdaptiveThumbnailZoom(9, 16, 200, 130) - 1.517948717948718) < 1e-12);
});

test("極端な縦画像と横画像は50%より小さくしない", () => {
  const portraitScale = getAdaptiveThumbnailScale(900, 1600, 200, 130);
  const landscapeScale = getAdaptiveThumbnailScale(4000, 500, 200, 130);
  const portraitTargetScale = Math.min(900 / 1600 / (200 / 130), 200 / 130 / (900 / 1600));
  const landscapeTargetScale = Math.min(4000 / 500 / (200 / 130), 200 / 130 / (4000 / 500));
  const boostFactor = MIN_ADAPTIVE_THUMBNAIL_SCALE * (1 + ADAPTIVE_THUMBNAIL_READING_BOOST);
  assert.equal(portraitScale, MIN_ADAPTIVE_THUMBNAIL_SCALE);
  assert.equal(landscapeScale, MIN_ADAPTIVE_THUMBNAIL_SCALE);
  assert.equal(getAdaptiveThumbnailZoom(900, 1600, 200, 130), boostFactor / portraitTargetScale);
  assert.equal(getAdaptiveThumbnailZoom(4000, 500, 200, 130), boostFactor / landscapeTargetScale);
});

test("画像または枠の寸法が不正なときは従来の表示へ戻す", () => {
  assert.equal(getAdaptiveThumbnailScale(0, 900, 200, 130), 1);
  assert.equal(getAdaptiveThumbnailScale(1600, 900, Number.NaN, 130), 1);
  assert.equal(getAdaptiveThumbnailZoom(0, 900, 200, 130), 1);
});

test("補正後の描画寸法を直接指定しても画像の大きさと中央位置は変わらない", () => {
  for (const [sourceWidth, sourceHeight] of [
    [400, 260],
    [1600, 900],
    [900, 1600],
    [4000, 500],
  ]) {
    const zoom = getAdaptiveThumbnailZoom(sourceWidth, sourceHeight, 200, 130);
    const layout = getThumbnailZoomLayout(200, 130, zoom);
    const oldImageScale = Math.min(200 / sourceWidth, 130 / sourceHeight) * zoom;
    const newImageScale = Math.min(layout.width / sourceWidth, layout.height / sourceHeight);
    assert.ok(Math.abs(oldImageScale - newImageScale) < 1e-12);
    assert.equal(layout.left + layout.width / 2, 100);
    assert.equal(layout.top + layout.height / 2, 65);
    assert.equal(layout.position, "absolute");
    assert.equal(layout.right, "auto");
    assert.equal(layout.bottom, "auto");
  }
});

test("正規化される公式ホストも表示判定へ残し、似たホストは除外する", () => {
  for (const url of [
    "https://%79outu.be/abcdefghijk",
    "https://you\ttube.com/watch?v=abcdefghijk",
    "https://ｙｏｕｔｕ．ｂｅ/abcdefghijk",
    "https://i.%79timg.com/vi/abcdefghijk/hqdefault.jpg",
  ])
    assert.equal(isYouTubeThumbnailUrl(url), true, url);
  for (const url of [
    "https://youtu.be.example.test/abcdefghijk",
    "https://youtu.be@media.example.test/photo.jpg",
    "https://media.example.test/photo.jpg?next=https://youtu.be/abcdefghijk",
  ])
    assert.equal(isYouTubeThumbnailUrl(url), false, url);
});

test("無関係な画像はYouTube判定の同期URL解析を省く", () => {
  let parses = 0;
  class ObservedURL extends URL {
    constructor(...args) {
      super(...args);
      parses++;
    }
  }
  const api = loadTypeScriptModule(new URL("./thumbnailFit.ts", import.meta.url), {}, { URL: ObservedURL });
  for (const url of ["https://media.example.test/photo.jpg", "file:///tmp/thumbnail.jpg", "not-a-url"])
    assert.equal(api.isYouTubeThumbnailUrl(url), false);
  assert.equal(parses, 0, "再mountごとの解析オブジェクト生成を避ける");
});

test("公式ホスト各位置のpercent・全角・タブを候補の除外で取りこぼさない", () => {
  for (const [host, path] of [
    ["youtu.be", "/abcdefghijk"],
    ["i.ytimg.com", "/vi/abcdefghijk/hqdefault.jpg"],
  ]) {
    for (let index = 0; index < host.length; index++) {
      const character = host[index];
      for (const variant of [
        `${host.slice(0, index)}%${character.charCodeAt(0).toString(16)}${host.slice(index + 1)}`,
        `${host.slice(0, index)}${String.fromCharCode(character.charCodeAt(0) + 0xfee0)}${host.slice(index + 1)}`,
        `${host.slice(0, index)}\t${host.slice(index)}`,
      ]) {
        const url = `https://${variant}${path}`;
        assert.equal(new URL(url).hostname, host);
        assert.equal(isYouTubeThumbnailUrl(url), true, url);
      }
    }
  }
});

test("YouTubeは縦横が収まる最小候補を選び、最大を超えても元動画のIDを保つ", () => {
  const base = "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg";
  for (const [width, height, name] of [
    [320, 180, "mqdefault"],
    [320, 181, "hqdefault"],
    [480, 360, "hqdefault"],
    [525, 341.25, "sddefault"],
    [640, 480, "sddefault"],
    [641, 480, "maxresdefault"],
    [1500, 960, "maxresdefault"],
  ])
    assert.equal(getYouTubePosterUrl(base, width, height), base.replace("hqdefault", name));
  const x = "https://pbs.twimg.com/media/Example?format=jpg&name=large";
  assert.equal(getYouTubePosterUrl(x, 525, 342), x);
});

test("画像寸法と枠寸法が不正なら倍率を補正せず、デコード結果にも保存しない", () => {
  for (const invalid of [0, -1, Number.NaN, Infinity, -Infinity]) {
    for (let index = 0; index < 4; index++) {
      const dimensions = [100, 800, 200, 130];
      dimensions[index] = invalid;
      assert.equal(getAdaptiveThumbnailScale(...dimensions), 1);
      assert.equal(getAdaptiveThumbnailZoom(...dimensions), 1);
      if (index < 2) assert.equal(getStableThumbnailDimensions(null, "image", ...dimensions.slice(0, 2)), null);
    }
  }
});
