import type { MediaLink } from "@/functions/media/mediaUrl";

/** メディアURLから端末保存に使える安全なファイル名を作成する。 */
export function getMediaFileName(media: MediaLink) {
  try {
    const pathname = new URL(media.previewUrl).pathname;
    const decodedName = decodeURIComponent(pathname.split("/").filter(Boolean).at(-1) ?? "");
    const withoutControlCharacters = Array.from(decodedName, (character) =>
      character.charCodeAt(0) < 32 ? "_" : character,
    ).join("");
    const sanitizedName = withoutControlCharacters.replace(/[\\/:*?"<>|]/g, "_").slice(-120);
    if (sanitizedName.includes(".")) return sanitizedName;
  } catch {
    // URLを解析できない場合は種別に応じた既定名を使う。
  }
  return `ole-board-browser-${Date.now()}.${media.type === "image" ? "jpg" : "mp4"}`;
}
