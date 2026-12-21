import { Platform } from "react-native";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { MEDIA_LAYOUT_NONE } from "@/functions/media/mediaUrl";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import { estimateResponseMountCost } from "@/functions/thread/prioritizedMountRange";
import { maySplitResponseBodyIntoRenderChunks } from "@/functions/thread/responseBodyRenderChunks";

/** 引用と新着は同じセルにあるため、どちらかが長文なら段階描画の対象にする。 */
export function mayRenderResponseBodyInChunks(item: TreeResponse): boolean {
  if (Platform.OS !== "android") return false;
  const quote = item.treeRepost;
  return (
    maySplitResponseBodyIntoRenderChunks(item.body.length, item.bodyLayoutHint) ||
    (quote !== undefined && maySplitResponseBodyIntoRenderChunks(quote.body.length, quote.bodyLayoutHint))
  );
}

/** 両方ともURLなしと解析済みの場合だけ、画像の先読み・解放通知を省く。 */
export function mayRenderResponseMedia(item: TreeResponse): boolean {
  return (
    item.bodyHasUrlScheme !== false || (item.treeRepost !== undefined && item.treeRepost.bodyHasUrlScheme !== false)
  );
}

/** 本文を再解析せず、DATのヒントからレス1件の生成負荷を見積もる。 */
function responseCost(item: typeParseDat) {
  return estimateResponseMountCost(
    item.body.length,
    typeof item.bodyLayoutHint === "object" ? item.bodyLayoutHint.length : 1,
    item.mediaLayoutHint !== undefined && item.mediaLayoutHint !== MEDIA_LAYOUT_NONE,
  );
}

/** 引用が付く最初の返信にだけ、引用元の描画負荷を加算する。 */
export function getResponseCellMountCost(item: TreeResponse) {
  return responseCost(item) + (item.treeRepost ? responseCost(item.treeRepost) : 0);
}
