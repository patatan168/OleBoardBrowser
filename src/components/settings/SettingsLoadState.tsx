/** 設定の読込中表示と、読込失敗からの再試行を共通化する。 */
import { Pressable, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

/** 保存実値が不明な間は設定フォームを表示せず、再読込へ案内する。 */
export function SettingsLoadState({ message, retry }: { message: string | null; retry: () => Promise<void> }) {
  const { isDark } = useAppTheme();
  const color = isDark ? "#a8b3c4" : "#64748b";
  return (
    <View style={{ padding: 24, gap: 16 }}>
      <Text accessibilityRole={message ? "alert" : undefined} style={{ color, textAlign: "center" }}>
        {message ?? "読み込み中…"}
      </Text>
      {message ? (
        <Pressable accessibilityRole="button" onPress={() => void retry()} style={{ padding: 12 }}>
          <Text style={{ color, textAlign: "center" }}>再試行</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
