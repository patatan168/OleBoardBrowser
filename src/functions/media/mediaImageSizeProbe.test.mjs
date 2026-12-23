import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as wait from "../common/waitForResponse.ts";
import * as httpFailure from "./mediaHttpFailure.ts";

test("画像のHEADが5秒間無応答なら中断し、サイズ不明の設定を尊重する", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let status;
  let requestSignal;
  const { probeMediaImageSize } = loadTypeScriptModule(
    new URL("./mediaImageSizeProbe.ts", import.meta.url),
    {
      "@/functions/media/mediaHttpFailure": httpFailure,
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
        if (status) return Promise.resolve(new Response(null, { status }));
        requestSignal = options.signal;
        return new Promise(() => {});
      },
    },
  );
  for (const allowUnknownSize of [true, false]) {
    const pending = probeMediaImageSize("https://example.test/image", { maximumBytes: 1000, allowUnknownSize });
    assert.equal(requestSignal.aborted, false);
    t.mock.timers.tick(4999);
    assert.equal(requestSignal.aborted, false);
    t.mock.timers.tick(1);
    assert.equal((await pending).allowed, allowUnknownSize);
    assert.equal(requestSignal.aborted, true);
  }
  for (status of [403, 404, 410, 429, 503, 405]) {
    const probe = probeMediaImageSize("https://example.test/image", { maximumBytes: 1000, allowUnknownSize: true });
    if (status === 405 || status === 429) assert.equal((await probe).allowed, true);
    else await assert.rejects(probe, { name: "MediaHttpError", status });
  }
});
