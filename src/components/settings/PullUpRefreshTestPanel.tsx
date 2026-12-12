/** 引っ張り更新の実機再現値と取消条件を、開発者画面から擬似検証する。 */
import { Button, Host } from "@expo/ui";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import {
  type PullUpRefreshDiagnosticResult,
  runPullUpRefreshDiagnostics,
} from "@/functions/thread/pullUpRefreshDiagnostics";

const OUTCOME_LABELS = { refresh: "更新成立", recover: "末尾を再確認", settle: "更新せず収納" };

/** 通信や保存設定を変えず、本番と同じ末尾境界・更新判定を実行して結果を表示する。 */
export function PullUpRefreshTestPanel() {
  const { palette, isDark } = useAppTheme();
  const [results, setResults] = useState<PullUpRefreshDiagnosticResult[] | null>(null);
  const [width, setWidth] = useState(0);
  const textStyle = { color: palette.text };
  const passedCount = results?.filter((result) => result.passed).length ?? 0;

  return (
    <View style={[styles.card, { borderColor: isDark ? "#475569" : "#cbd5e1" }]}>
      <Text style={[styles.title, textStyle]}>引っ張り更新の再現テスト</Text>
      <Text style={[styles.description, textStyle]}>
        「末尾位置が同じまま再レイアウトが発生するケース」を実測値で再生します。
        通信は行わず、本番の更新判定を確認します。指操作や画面の揺れは実際のスレッドで確認してください。
      </Text>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Host matchContents={{ vertical: true }} style={{ width }} colorScheme={isDark ? "dark" : "light"}>
            <Button label="引っ張り更新を擬似検証" onPress={() => setResults(runPullUpRefreshDiagnostics())} />
          </Host>
        ) : null}
      </View>
      {results ? (
        <View accessibilityLiveRegion="polite" style={styles.results}>
          <Text style={[styles.title, textStyle]}>
            {passedCount === results.length ? "成功" : "失敗"}：{passedCount} / {results.length}件
          </Text>
          {results.map((result) => (
            <Text key={result.label} style={[styles.description, textStyle]}>
              {result.passed ? "✓" : "×"} {result.label}：{OUTCOME_LABELS[result.actual]}
              {result.passed ? "" : `（期待：${OUTCOME_LABELS[result.expected]}）`}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  title: { fontSize: 16, fontWeight: "700" },
  description: { fontSize: 14, lineHeight: 21 },
  results: { gap: 8 },
});
