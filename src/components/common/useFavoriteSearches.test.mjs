/** 非同期保存の境界を差し替え、お気に入り操作を再描画と画面切替で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as favoriteSearch from "../../functions/common/favoriteSearch.ts";

function setup() {
  const fixture = componentFixture();
  const { useFavoriteSearches } = loadTypeScriptModule(new URL("./useFavoriteSearches.ts", import.meta.url), {
    react: { ...fixture.react, useLayoutEffect: fixture.react.useEffect },
    "@/functions/common/favoriteSearch": favoriteSearch,
  });
  return (options) => fixture.render(useFavoriteSearches, options);
}

test("お気に入りは読込確定後の登録状態で切り替え、同一フレームの二重操作を防ぐ", async () => {
  const render = setup();
  const load = Promise.withResolvers();
  const save = Promise.withResolvers();
  const favorite = favoriteSearch.createFavoriteResponseSearch("猫 犬", true, false);
  const writes = [];
  const options = {
    query: "  猫 犬  ",
    orMode: true,
    load: () => load.promise,
    save: (condition, enabled) => {
      writes.push({ condition, enabled });
      return save.promise;
    },
  };
  assert.equal(render(options).favoriteSearchDisabled, true);
  await render(options).toggleFavoriteSearch();
  assert.equal(writes.length, 0);

  load.resolve([favorite]);
  await load.promise;
  const view = render(options);
  assert.equal(view.searchBookmarked, true);
  const first = view.toggleFavoriteSearch();
  await view.toggleFavoriteSearch();
  assert.deepEqual(writes, [{ condition: favorite, enabled: false }]);
  assert.equal(render(options).favoriteSearchSaving, true);
  save.resolve([]);
  await first;
  assert.equal(render(options).favoriteSearchSaving, false);
  assert.equal(render(options).searchBookmarked, false);
});

test("板切替と閉じ直しの後は以前の読込・保存・通知を適用せず、現在の保存失敗は再試行できる", async () => {
  const render = setup();
  const oldRead = Promise.withResolvers();
  const newRead = Promise.withResolvers();
  const oldWrite = Promise.withResolvers();
  const notices = [];
  const favorite = favoriteSearch.createFavoriteResponseSearch("現在の板", false, false);
  const loadFirstBoard = () => oldRead.promise;
  const loadSecondBoard = () => newRead.promise;
  let write = oldWrite;
  const options = {
    query: favorite.query,
    orMode: false,
    load: loadFirstBoard,
    save: () => write.promise,
    onSaved: (value) => notices.push(value),
    onError: (message) => notices.push(message),
  };
  render(options);
  options.load = loadSecondBoard;
  render(options);
  oldRead.resolve([favoriteSearch.createFavoriteResponseSearch("古い板", false, false)]);
  await oldRead.promise;
  assert.equal(render(options).favoriteSearches.length, 0);
  newRead.resolve([]);
  await newRead.promise;
  const oldSave = render(options).toggleFavoriteSearch();

  render({ ...options, load: null });
  const reopenedLoad = Promise.withResolvers();
  options.load = () => reopenedLoad.promise;
  render(options);
  oldWrite.resolve([favorite]);
  await oldSave;
  assert.equal(render(options).favoriteSearches.length, 0);
  assert.deepEqual(notices, []);
  reopenedLoad.resolve([]);
  await reopenedLoad.promise;

  write = Promise.withResolvers();
  const failed = render(options).toggleFavoriteSearch();
  write.reject(Error("write failed"));
  await failed;
  assert.equal(render(options).favoriteSearchError, "お気に入り検索を保存できませんでした");
  write = Promise.withResolvers();
  const retry = render(options).toggleFavoriteSearch();
  write.resolve([favorite]);
  await retry;
  assert.equal(render(options).searchBookmarked, true);
  assert.equal(render(options).favoriteSearchError, null);
  assert.deepEqual(notices, ["お気に入り検索を保存できませんでした", true]);
});
