import { Directory, File, Paths } from "expo-file-system";
import {
  MAX_THEME_BACKGROUND_IMAGE_BYTES,
  type StoredThemeBackgroundImage,
  type ThemeBackgroundImageInput,
} from "./themeBackgroundImageTypes";

const backgroundImageDirectory = new Directory(Paths.document, "theme-backgrounds");

/** ファイル名またはMIME型から、保存用の安全な画像拡張子を返す。 */
function resolveImageExtension(input: ThemeBackgroundImageInput) {
  const fileExtension = /\.([a-z0-9]{2,5})$/iu.exec(input.fileName ?? "")?.[1]?.toLowerCase();
  if (fileExtension && ["avif", "gif", "heic", "jpeg", "jpg", "png", "webp"].includes(fileExtension)) {
    return fileExtension === "jpeg" ? "jpg" : fileExtension;
  }
  const mimeExtension = input.mimeType?.toLowerCase().split("/")[1];
  if (mimeExtension && ["avif", "gif", "heic", "jpeg", "jpg", "png", "webp"].includes(mimeExtension)) {
    return mimeExtension === "jpeg" ? "jpg" : mimeExtension;
  }
  return "jpg";
}

/** 背景画像の保存ディレクトリを必要な場合だけ作成する。 */
function ensureBackgroundImageDirectory() {
  if (!backgroundImageDirectory.exists) {
    backgroundImageDirectory.create({ idempotent: true, intermediates: true });
  }
}

/** 選択画像を再起動後も残るアプリ管理領域へコピーする。 */
export async function saveThemeBackgroundImage(input: ThemeBackgroundImageInput): Promise<StoredThemeBackgroundImage> {
  ensureBackgroundImageDirectory();
  const id = `background-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${resolveImageExtension(input)}`;
  const source = new File(input.uri);
  const destination = new File(backgroundImageDirectory, id);
  if (source.size !== null && source.size > MAX_THEME_BACKGROUND_IMAGE_BYTES) {
    throw new Error("背景画像は25MB以下を選択してください");
  }
  try {
    await source.copy(destination);
    const storedSize = destination.size;
    if (storedSize === null) throw new Error("背景画像のサイズを確認できませんでした");
    if (storedSize > MAX_THEME_BACKGROUND_IMAGE_BYTES) {
      throw new Error("背景画像は25MB以下を選択してください");
    }
    return { id, uri: destination.uri };
  } catch (reason) {
    try {
      if (destination.exists) destination.delete();
    } catch {
      // コピー元の読込・容量エラーを優先し、失敗した一時ファイルの削除エラーで上書きしない。
    }
    throw reason;
  }
}

/** 保存済み背景画像が存在する場合だけ表示URIを返す。 */
export async function loadThemeBackgroundImageUri(id: string): Promise<string | null> {
  const file = new File(backgroundImageDirectory, id);
  return file.exists ? file.uri : null;
}

/** 指定された保存済み背景画像だけを削除する。 */
export async function deleteThemeBackgroundImage(id: string): Promise<void> {
  const file = new File(backgroundImageDirectory, id);
  if (file.exists) file.delete();
}

/** ネイティブのfile URIには明示的な解放処理が不要。 */
export function releaseThemeBackgroundImageUri(_uri: string | null): void {}
