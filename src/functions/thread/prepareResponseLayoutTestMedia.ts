import { RESPONSE_LAYOUT_TEST_MEDIA_ROOT } from "./responseLayoutTestData";
import { registerResponseLayoutTestMedia } from "./responseLayoutTestMediaRegistry";
import { getResponseLayoutTestMediaAssets } from "./responseLayoutTestMediaVariants";

/** Webでは自作素材をdata URIとして登録し、ネットワークを使わず表示する。 */
export async function prepareResponseLayoutTestMedia(stress = false) {
  return registerResponseLayoutTestMedia(
    getResponseLayoutTestMediaAssets(stress).map(
      (asset) =>
        [
          `${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/${asset.name}`,
          { uri: `data:${asset.mime};base64,${asset.base64}`, byteLength: asset.byteLength },
        ] as const,
    ),
  );
}
