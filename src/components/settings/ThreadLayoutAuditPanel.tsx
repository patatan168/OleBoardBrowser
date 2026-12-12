/** 表示中のスレッドの計測結果を表示・コピーする設定パネル。 */
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { copyTextToClipboard } from "@/functions/common/copyTextToClipboard";
import { threadLayoutAudit } from "@/functions/thread/threadLayoutAudit";

/** 起動中の計測結果を表示し、本文を含まないJSONとして取り出す。 */
export function ThreadLayoutAuditPanel() {
  const { palette } = useAppTheme();
  const [report, setReport] = useState(() => threadLayoutAudit.snapshot());
  const [message, setMessage] = useState("");
  const latest = report.models.at(-1);
  const px = (value: number) => `${value.toFixed(2)}px`;
  const color = { color: palette.text };

  /** 表示中の結果と同じスナップショットをクリップボードへ渡す。 */
  const copy = async () => {
    const nextReport = threadLayoutAudit.snapshot();
    setReport(nextReport);
    try {
      await copyTextToClipboard(JSON.stringify(nextReport, null, 2));
      setMessage("高さ測定の結果をコピーしました");
    } catch {
      setMessage("コピーできませんでした");
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: palette.surface }]}>
      <Text style={[styles.title, color]}>高さ測定の結果</Text>
      <Text style={[styles.description, color]}>
        検証スレッドでは自動計測します。通常のスレッドは「スレッドレイアウト計測」を有効にして表示してください。起動中の直近16条件を保持します。
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setReport(threadLayoutAudit.snapshot());
          setMessage("");
        }}
        style={styles.button}
      >
        <Text style={styles.link}>高さ測定の結果を更新</Text>
      </Pressable>
      {latest ? (
        <>
          <Text selectable style={color}>
            {`直近の条件 #${latest.modelId}\n実測済み ${latest.observedCount} / ${latest.itemCount}件\n確定後の照合 ${latest.checkedCount}件・未照合 ${latest.uncheckedCount}件\n予測との差：平均 ${px(latest.meanEstimateDelta)}・最大 ${px(latest.maxEstimateDelta)}\n再測定時の変化：最大 ${px(latest.maxRemeasureDelta)}\n確定後の照合差：最大 ${px(latest.maxResidual)}\n最新の照合で1px超：${latest.currentMismatchCount}件`}
          </Text>
          {latest.checkedCount === 0 ? (
            <Text style={color}>まだ照合できていません。スレッドを表示してから更新してください。</Text>
          ) : null}
          {latest.mismatchItems.map((item) => (
            <Text
              key={item.itemKey}
              style={color}
            >{`レス${item.itemKey}：保持 ${px(item.modelHeight ?? 0)} / 実測 ${px(item.nativeHeight ?? 0)} / 差 ${px(item.residual ?? 0)}`}</Text>
          ))}
          {latest.truncated ? <Text style={color}>記録上限に達したため、一部のレスは未集計です。</Text> : null}
          <Text style={[styles.description, color]}>
            予測差とNG展開などによる高さ変更は、測定ミスとは限りません。確定後の照合は描画が落ち着いてから端末へ高さを再照会します。未照合レスや文字の欠け・画面上の揺れは別途確認が必要です。単位はレイアウト上のpxです。
          </Text>
          <Pressable accessibilityRole="button" onPress={() => void copy()} style={styles.button}>
            <Text style={styles.link}>高さ測定の結果をJSONコピー</Text>
          </Pressable>
        </>
      ) : (
        <Text style={color}>計測結果はまだありません。</Text>
      )}
      {message ? <Text style={color}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 12, gap: 12 },
  title: { fontSize: 16, fontWeight: "700" },
  description: { fontSize: 13, lineHeight: 20 },
  button: { paddingVertical: 12, minHeight: 44 },
  link: { color: "#3b82f6", fontSize: 14, fontWeight: "600" },
});
