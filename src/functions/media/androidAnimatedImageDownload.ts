/** Android以外では専用HTTP/1.1取得を利用しない。 */
export async function downloadAnimatedImageFileHttp1(
  _sourceUri: string,
  _destinationUri: string,
  _headers: Record<string, string> | undefined,
) {
  return false;
}

/** Android以外ではネイティブGIFサムネイル生成を利用しない。 */
export async function createGifThumbnailFile(
  _sourceUri: string,
  _destinationUri: string,
  _headers: Record<string, string> | undefined,
  _maximumPixels: number,
) {
  return false;
}
