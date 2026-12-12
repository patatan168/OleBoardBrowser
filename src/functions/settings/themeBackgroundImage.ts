import type { StoredThemeBackgroundImage, ThemeBackgroundImageInput } from "./themeBackgroundImageTypes";

export type { StoredThemeBackgroundImage, ThemeBackgroundImageInput } from "./themeBackgroundImageTypes";
export { MAX_THEME_BACKGROUND_IMAGE_BYTES } from "./themeBackgroundImageTypes";

/** 実行環境別の保存実装がない場合は背景画像を保存できない。 */
export async function saveThemeBackgroundImage(_input: ThemeBackgroundImageInput): Promise<StoredThemeBackgroundImage> {
  throw new Error("この環境では背景画像を保存できません");
}

/** 実行環境別の保存実装がない場合は保存画像なしとして扱う。 */
export async function loadThemeBackgroundImageUri(_id: string): Promise<string | null> {
  return null;
}

/** 実行環境別の保存実装がない場合は削除処理を行わない。 */
export async function deleteThemeBackgroundImage(_id: string): Promise<void> {}

/** Webのobject URL以外では解放処理を行わない。 */
export function releaseThemeBackgroundImageUri(_uri: string | null): void {}
