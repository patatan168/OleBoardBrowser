/** ネイティブのAA用フォントを登録し、初回表示までに使用できるようにする。 */
import { useFonts } from "expo-font";

const fonts = { Textar: require("../../../public/fonts/textar-light.ttf") };

/** 読込完了または代替フォントで表示できる状態になったらtrueを返す。 */
export function useAppFontReady(): boolean {
  const [loaded, error] = useFonts(fonts);
  return loaded || Boolean(error);
}
