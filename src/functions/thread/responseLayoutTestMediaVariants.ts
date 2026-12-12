import { RESPONSE_LAYOUT_TEST_LARGE_MEDIA_ASSETS } from "./responseLayoutTestLargeMediaAssets.ts";
import { RESPONSE_LAYOUT_TEST_MEDIA_ASSETS } from "./responseLayoutTestMediaAssets.ts";

/** 継続スクロールでは192個の異なる取得元を作り、1枚だけの再利用で負荷を過小評価しない。 */
export function getResponseLayoutTestMediaAssets(stress = false) {
  if (!stress) return RESPONSE_LAYOUT_TEST_MEDIA_ASSETS;
  return [
    ...RESPONSE_LAYOUT_TEST_MEDIA_ASSETS,
    ...Array.from({ length: 64 }, (_, index) =>
      RESPONSE_LAYOUT_TEST_LARGE_MEDIA_ASSETS.map((asset) => ({
        ...asset,
        name: `stress-${index}-${asset.name}`,
      })),
    ).flat(),
  ];
}
