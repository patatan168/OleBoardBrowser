import { Buffer } from "buffer";
import { Directory, File, Paths } from "expo-file-system";
import { RESPONSE_LAYOUT_TEST_MEDIA_ROOT } from "./responseLayoutTestData";
import { registerResponseLayoutTestMedia } from "./responseLayoutTestMediaRegistry";
import { getResponseLayoutTestMediaAssets } from "./responseLayoutTestMediaVariants";

/** 自作素材を専用キャッシュへ展開し、通常の画像・動画表示経路へ登録する。 */
export async function prepareResponseLayoutTestMedia(stress = false) {
  const directory = new Directory(Paths.cache, "response-layout-test-media");
  directory.create({ idempotent: true, intermediates: true });
  return registerResponseLayoutTestMedia(
    getResponseLayoutTestMediaAssets(stress).map((asset) => {
      const file = new File(directory, stress && asset.name.startsWith("stress-") ? `large-${asset.name}` : asset.name);
      file.create({ overwrite: true, intermediates: true });
      file.write(new Uint8Array(Buffer.from(asset.base64, "base64")));
      return [
        `${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/${asset.name}`,
        { uri: file.uri, byteLength: asset.byteLength },
      ] as const;
    }),
  );
}
