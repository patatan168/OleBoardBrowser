/** Androidでは値だけを受け取るネイティブの選択マークを表示する。 */
import { Host } from "@expo/ui";
import { RadioButton } from "@expo/ui/jetpack-compose";

/** 選択行の押下は親へ任せ、ネイティブUIへは選択状態だけを渡す。 */
export function SettingChoiceIndicator({ selected, isDark }: { selected: boolean; isDark: boolean }) {
  return (
    <Host style={{ width: 48, height: 48 }} colorScheme={isDark ? "dark" : "light"}>
      <RadioButton selected={selected} />
    </Host>
  );
}
