/** Android以外のメディア取得をExpo File Systemへ渡す。 */
import { File } from "expo-file-system";

import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";

export const checksPreviewSizeOnDownload = false;

/** 指定された一時ファイルへ取得し、既存ファイルは置き換える。 */
export function downloadMediaFile(
  url: string,
  destination: File,
  headers?: Record<string, string>,
  _type: "image" | "video" = "image",
  _previewPolicy?: MediaImageSizePolicy,
) {
  return File.downloadFileAsync(url, destination, { headers, idempotent: true });
}
