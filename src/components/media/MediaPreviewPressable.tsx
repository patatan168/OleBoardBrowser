/** プレビュー付きカードの操作と、画像の取得許可を同じWebボタンで受け付ける。 */
import { createContext, useCallback, useState } from "react";
import { Platform, Pressable, type PressableProps } from "react-native";

type PreviewPressAction = {
  label: string;
  hint: string;
  onPress?: () => void;
};
type RegisterPreviewPressAction = (action: PreviewPressAction) => () => void;

/** 埋め込まれた画像が、カードの操作を一時的に置き換えるための登録先。 */
export const MediaPreviewPressContext = createContext<RegisterPreviewPressAction | null>(null);

/** 取得制限中はカードの操作名と押下先を切り替え、解除後は元の操作へ戻す。 */
function ManagedMediaPreviewPressable({ filtering, ...props }: PreviewProps) {
  const [action, setAction] = useState<PreviewPressAction | null>(null);
  const register = useCallback<RegisterPreviewPressAction>((next) => {
    setAction(next);
    return () => setAction((current) => (current === next ? null : current));
  }, []);
  const pressOverride: PressableProps | undefined = action
    ? {
        accessibilityLabel: action.label,
        accessibilityHint: action.hint,
        accessibilityState: undefined,
        onLongPress: filtering ? props.onLongPress : undefined,
        onPress: !action.onPress
          ? props.onPress
          : (event) => {
              event.stopPropagation();
              action.onPress?.();
            },
      }
    : filtering
      ? { onPress: (event) => event.stopPropagation() }
      : undefined;
  return (
    <MediaPreviewPressContext.Provider value={register}>
      <Pressable {...props} {...pressOverride} />
    </MediaPreviewPressContext.Provider>
  );
}

type PreviewProps = PressableProps & { filtering?: boolean };

/** ネイティブでは通常の押下部品を使い、Webではカードと画像の操作を一つにまとめる。 */
export function MediaPreviewPressable({ filtering, ...props }: PreviewProps) {
  if (filtering) return <ManagedMediaPreviewPressable {...props} filtering />;
  // RN Webではbuttonロールだけがbutton要素になる。元の要素を保つことで取得開始時の再マウントも防ぐ。
  if (Platform.OS === "web" && (props.role ?? props.accessibilityRole) === "button") {
    return <ManagedMediaPreviewPressable {...props} />;
  }
  return <Pressable {...props} />;
}
