import { Button, Host, Row } from "@expo/ui";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { TUTORIAL_INSTRUCTIONS, type TutorialStep } from "./tutorialFlow";

type Props = {
  step: TutorialStep;
  saving?: boolean;
  error?: string | null;
  onDismiss: () => void;
  onStart?: () => void;
  onPreferences: () => void;
};

/** 操作対象を隠さず、現在の操作と終了ボタンを実画面の上端へ表示する。 */
export function TutorialHint({ step, saving = false, error, onDismiss, onStart, onPreferences }: Props) {
  const { palette, isDark } = useAppTheme();
  const current = TUTORIAL_INSTRUCTIONS[step];
  return (
    <View style={[styles.hint, { backgroundColor: palette.surface, borderColor: palette.link }]}>
      <ScrollView style={styles.instructions}>
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[styles.title, { color: palette.text }]}
        >
          {current.number ? `${current.number} / 8　` : ""}
          {current.title}
        </Text>
        <Text style={[styles.body, { color: palette.text }]}>{current.body}</Text>
        {error ? (
          <Text accessibilityRole="alert" style={{ color: palette.text }}>
            {error}
          </Text>
        ) : null}
      </ScrollView>
      <Host matchContents={{ vertical: true }} colorScheme={isDark ? "dark" : "light"} style={{ width: "100%" }}>
        <Row spacing={12}>
          <Button label={saving ? "保存中…" : "終了"} variant="text" disabled={saving} onPress={onDismiss} />
          {step === "welcome" ? <Button label="操作を始める" disabled={saving} onPress={onStart} /> : null}
          {step === "welcome" || step === "posted" ? (
            <Button
              label={step === "welcome" ? "設定から始める" : "好みの設定へ"}
              disabled={saving}
              onPress={onPreferences}
            />
          ) : null}
        </Row>
      </Host>
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { borderBottomWidth: 2, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4, gap: 4 },
  instructions: { maxHeight: 136 },
  title: { fontSize: 17, fontWeight: "700", marginBottom: 5 },
  body: { fontSize: 14, lineHeight: 21 },
});
