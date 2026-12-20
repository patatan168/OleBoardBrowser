/** 書き込み履歴設定の読込・保存と履歴出力を提供する。 */
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { exportKakikomiLog } from "@/functions/post/kakikomiLog";
import { loadKakikomiSettings, saveKakikomiSettings } from "@/functions/post/kakikomiSettings";

import { SettingsLoadState } from "./SettingsLoadState";
import { SettingsToggleRow } from "./SettingsToggleRow";
import { useSettingsPanel } from "./useSettingsPanel";

/** 成功した投稿の履歴をkakikomi.txtへ書き出す設定画面。 */
export function KakikomiLogPanel() {
  const { isDark } = useAppTheme();
  const { settings, saving, message, setMessage, retry, persist } = useSettingsPanel(
    true,
    "書き込み履歴設定",
    loadKakikomiSettings,
    saveKakikomiSettings,
  );
  const [exporting, setExporting] = useState(false);

  /** 保存先を選択し、累積した書き込み履歴を出力する。 */
  const exportLog = async () => {
    if (exporting) return;
    setExporting(true);
    setMessage(null);
    try {
      const result = await exportKakikomiLog();
      if (result === "downloaded") setMessage("kakikomi.txtを書き出しました");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "kakikomi.txtを書き出せませんでした");
    } finally {
      setExporting(false);
    }
  };

  if (!settings) return <SettingsLoadState message={message} retry={retry} />;

  return (
    <ScrollView
      contentContainerStyle={settingsPanelStyles.content}
      style={[settingsPanelStyles.screen, isDark && settingsPanelStyles.screenDark]}
    >
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <SettingsToggleRow
          title="書き込み履歴を保存"
          description="成功したレス投稿と新規スレッド作成を、Jane Xeno互換形式で記録します。オフでも下書きは全体で3件まで保持し、最新の1件だけ端末に保存します。"
          prominent
          accessibilityLabel="書き込み履歴の保存を切り替え"
          disabled={saving}
          onValueChange={(enabled) => void persist({ saveHistory: enabled })}
          value={settings.saveHistory}
        />
        <Text style={[settingsPanelStyles.notice, isDark && settingsPanelStyles.noticeDark]}>
          名前、メール欄、本文、投稿先URLを含むため、ファイルの取り扱いに注意してください。
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={exporting}
          onPress={() => void exportLog()}
          style={({ pressed }) => [styles.button, (pressed || exporting) && styles.pressed]}
        >
          <Text style={styles.buttonText}>{exporting ? "書き出し中…" : "kakikomi.txtを書き出す"}</Text>
        </Pressable>
      </View>
      {message ? <Text style={[styles.message, isDark && settingsPanelStyles.headingTextDark]}>{message}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: "#2563eb",
  },
  buttonText: { color: "#fff", fontWeight: "700" },
  pressed: { opacity: 0.65 },
  message: { color: "#334155", textAlign: "center" },
});
