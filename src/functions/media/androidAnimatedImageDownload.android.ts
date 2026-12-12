import { requireNativeModule } from "expo-modules-core";

type AndroidAnimatedImageModule = {
  createGifThumbnailAsync(
    sourceUri: string,
    destinationUri: string,
    headers: Record<string, string>,
    maximumPixels: number,
  ): Promise<string>;
  downloadFileHttp1Async(sourceUri: string, destinationUri: string, headers: Record<string, string>): Promise<string>;
};

const nativeModule = requireNativeModule<AndroidAnimatedImageModule>("AndroidAnimatedImage");

/** AndroidでHTTP/3を優先し、利用できない場合は相性回避用のHTTP/1.1で取得する。 */
export async function downloadAnimatedImageFileHttp1(
  sourceUri: string,
  destinationUri: string,
  headers: Record<string, string> | undefined,
) {
  await nativeModule.downloadFileHttp1Async(sourceUri, destinationUri, headers ?? {});
  return true;
}

/** GIFの先頭フレームだけをRange取得し、静止PNGとして保存する。 */
export async function createGifThumbnailFile(
  sourceUri: string,
  destinationUri: string,
  headers: Record<string, string> | undefined,
  maximumPixels: number,
) {
  await nativeModule.createGifThumbnailAsync(sourceUri, destinationUri, headers ?? {}, maximumPixels);
  return true;
}
