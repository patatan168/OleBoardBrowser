import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

test("画像のHEADが5秒間無応答なら中断し、サイズ不明の設定を尊重する", async () => {
  let timeout;
  let requestSignal;
  const wait = loadTypeScriptModule(
    new URL("../common/waitForResponse.ts", import.meta.url),
    {},
    {
      AbortController,
      AbortSignal,
      clearTimeout,
      setTimeout(callback, ms) {
        assert.equal(ms, 5000);
        timeout = callback;
      },
    },
  );
  const { probeMediaImageSize } = loadTypeScriptModule(
    new URL("./mediaImageSizeProbe.ts", import.meta.url),
    {
      "@/functions/common/waitForResponse": wait,
      "@/functions/media/mediaImageSizePolicy": loadTypeScriptModule(
        new URL("./mediaImageSizePolicy.ts", import.meta.url),
        {},
      ),
      "@/functions/media/mediaRequestUrl": { getMediaRequestUrl: (url) => url, getMediaRequestHeaders: () => ({}) },
      "@/functions/thread/responseLayoutTestMediaRegistry": { getResponseLayoutTestMedia: () => null },
    },
    {
      fetch: (_, options) => {
        requestSignal = options.signal;
        return new Promise(() => {});
      },
    },
  );
  for (const allowUnknownSize of [true, false]) {
    const pending = probeMediaImageSize("https://example.test/image", { maximumBytes: 1000, allowUnknownSize });
    assert.equal(requestSignal.aborted, false);
    timeout();
    assert.equal((await pending).allowed, allowUnknownSize);
    assert.equal(requestSignal.aborted, true);
  }
});
