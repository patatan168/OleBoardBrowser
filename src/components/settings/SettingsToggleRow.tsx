/** 説明付きの設定スイッチを共通の配置で表示する。 */
import { Switch, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { settingsPanelStyles as styles } from "./settingsPanelStyles";

type Props = {
  title: string;
  description: string;
  accessibilityLabel: string;
  value: boolean;
  disabled: boolean;
  onValueChange: (enabled: boolean) => void;
  prominent?: boolean;
};

/** 見出し、補足、既存の操作ラベルを持つ設定スイッチを表示する。 */
export function SettingsToggleRow({
  title,
  description,
  accessibilityLabel,
  value,
  disabled,
  onValueChange,
  prominent,
}: Props) {
  const { isDark } = useAppTheme();
  return (
    <View style={styles.switchRow}>
      <View style={styles.flex}>
        <Text
          style={[
            prominent ? styles.headingTitle : styles.compactTitle,
            isDark && (prominent ? styles.headingTextDark : styles.textDark),
          ]}
        >
          {title}
        </Text>
        <Text style={[prominent ? styles.headingDescription : styles.description, isDark && styles.secondaryTextDark]}>
          {description}
        </Text>
      </View>
      <Switch accessibilityLabel={accessibilityLabel} disabled={disabled} onValueChange={onValueChange} value={value} />
    </View>
  );
}
