/** 短時間で完了する読込では、ネイティブのスピナーを生成しない。 */
import { useEffect, useState } from "react";
import { ActivityIndicator, type ActivityIndicatorProps } from "react-native";

const LOADING_INDICATOR_DELAY_MS = 250;

/** 250ms以上続く読込だけ表示し、破棄時は予約を取り消す。色・大きさ等は既存の設定を引き継ぐ。 */
export function DeferredActivityIndicator(props: ActivityIndicatorProps) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), LOADING_INDICATOR_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return visible ? <ActivityIndicator {...props} /> : null;
}
