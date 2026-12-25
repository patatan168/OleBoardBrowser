/** 設定数値をタップ・長押し・直接入力で変更する共通コントロール。 */
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

type Props = {
  value: number;
  minimum: number;
  maximum: number;
  step: number;
  suffix?: string;
  decreaseLabel: string;
  increaseLabel: string;
  inputLabel: string;
  onCommit: (value: number) => void;
};

const LONG_PRESS_DELAY = 350;
const REPEAT_INTERVAL = 90;
const TAP_SAVE_DELAY = 220;

/** 入力値を設定範囲と刻みに合わせた整数へ補正する。 */
function normalizeValue(value: number, minimum: number, maximum: number, step: number) {
  const clamped = Math.min(maximum, Math.max(minimum, value));
  return Math.min(maximum, Math.max(minimum, minimum + Math.round((clamped - minimum) / step) * step));
}

/**
 * タップ、長押し連続変更、数値入力に対応した設定用ステッパー。
 * 連打中は表示だけを即時更新し、操作が落ち着いてから最終値を保存する。
 */
export function NumericStepper({
  value,
  minimum,
  maximum,
  step,
  suffix,
  decreaseLabel,
  increaseLabel,
  inputLabel,
  onCommit,
}: Props) {
  const { isDark } = useAppTheme();
  const initialValue = normalizeValue(value, minimum, maximum, step);
  const [displayValue, setDisplayValue] = useState(initialValue);
  const [inputText, setInputText] = useState(String(initialValue));
  const [longPressActive, setLongPressActive] = useState(false);
  const currentValueRef = useRef(initialValue);
  const inputFocusedRef = useRef(false);
  const inputDirtyRef = useRef(false);
  const longPressRef = useRef(false);
  const repeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommitRef = useRef(onCommit);

  useEffect(() => {
    onCommitRef.current = onCommit;
  }, [onCommit]);

  useEffect(() => {
    const normalized = normalizeValue(value, minimum, maximum, step);
    currentValueRef.current = normalized;
    setDisplayValue(normalized);
    if (!inputFocusedRef.current) setInputText(String(normalized));
  }, [maximum, minimum, step, value]);

  useEffect(
    () => () => {
      const shouldCommit = saveTimerRef.current !== null || repeatTimerRef.current !== null;
      if (repeatTimerRef.current !== null) clearInterval(repeatTimerRef.current);
      if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
      repeatTimerRef.current = null;
      saveTimerRef.current = null;
      if (shouldCommit) onCommitRef.current(currentValueRef.current);
    },
    [],
  );

  /** 表示値を変更し、数値入力中でなければ入力欄も同期する。 */
  const applyValue = (nextValue: number) => {
    const normalized = normalizeValue(nextValue, minimum, maximum, step);
    currentValueRef.current = normalized;
    setDisplayValue(normalized);
    if (!inputFocusedRef.current) setInputText(String(normalized));
    return normalized;
  };

  /** 連打を1回の保存へまとめるため、最終値の保存を少し遅延する。 */
  const scheduleCommit = (nextValue: number) => {
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      onCommitRef.current(nextValue);
    }, TAP_SAVE_DELAY);
  };

  /** 指定方向へ1段階変更し、変更後の値を返す。 */
  const stepValue = (direction: -1 | 1) => applyValue(currentValueRef.current + step * direction);

  /** 通常タップを即時表示し、連打終了後に保存する。 */
  const handlePress = (direction: -1 | 1) => {
    if (longPressRef.current) return;
    scheduleCommit(stepValue(direction));
  };

  /** 長押し開始後、離すまで一定間隔で値を変更する。 */
  const handleLongPress = (direction: -1 | 1) => {
    if (repeatTimerRef.current !== null) return;
    longPressRef.current = true;
    setLongPressActive(true);
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    stepValue(direction);
    repeatTimerRef.current = setInterval(() => stepValue(direction), REPEAT_INTERVAL);
  };

  /** 長押しを終了し、連続変更した最終値だけを保存する。 */
  const handlePressOut = () => {
    if (repeatTimerRef.current === null) return;
    clearInterval(repeatTimerRef.current);
    repeatTimerRef.current = null;
    onCommitRef.current(currentValueRef.current);
    setLongPressActive(false);
    setTimeout(() => {
      if (repeatTimerRef.current === null) longPressRef.current = false;
    }, 0);
  };

  /** 入力欄の整数を補正して表示と保存値へ反映する。 */
  const commitInput = () => {
    if (!inputDirtyRef.current) return;
    inputDirtyRef.current = false;
    if (!inputText.trim()) {
      setInputText(String(currentValueRef.current));
      return;
    }
    const parsed = Number(inputText);
    if (!Number.isFinite(parsed)) {
      setInputText(String(currentValueRef.current));
      return;
    }
    const normalized = applyValue(parsed);
    setInputText(String(normalized));
    onCommitRef.current(normalized);
  };

  const decreaseDisabled = displayValue <= minimum && !longPressActive;
  const increaseDisabled = displayValue >= maximum && !longPressActive;

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityHint="長押しで連続変更"
        accessibilityLabel={decreaseLabel}
        accessibilityRole="button"
        delayLongPress={LONG_PRESS_DELAY}
        disabled={decreaseDisabled}
        onLongPress={() => handleLongPress(-1)}
        onPress={() => handlePress(-1)}
        onPressOut={handlePressOut}
        style={({ pressed }) => [
          styles.button,
          isDark && styles.buttonDark,
          pressed && styles.pressed,
          isDark && pressed && styles.pressedDark,
          decreaseDisabled && styles.disabled,
        ]}
      >
        <Text style={[styles.buttonText, isDark && styles.textDark]}>−</Text>
      </Pressable>
      <View style={[styles.inputGroup, isDark && styles.inputGroupDark]}>
        <TextInput
          accessibilityLabel={inputLabel}
          autoCorrect={false}
          disableFullscreenUI
          inputMode="numeric"
          onBlur={() => {
            inputFocusedRef.current = false;
            commitInput();
          }}
          onChangeText={(text) => {
            if (!/^\d*$/.test(text)) return;
            inputDirtyRef.current = true;
            setInputText(text);
          }}
          onFocus={() => {
            inputFocusedRef.current = true;
            inputDirtyRef.current = false;
          }}
          onSubmitEditing={commitInput}
          returnKeyType="done"
          selectTextOnFocus
          style={[styles.input, isDark && styles.textDark]}
          value={inputText}
        />
        {suffix ? <Text style={[styles.suffix, isDark && styles.secondaryTextDark]}>{suffix}</Text> : null}
      </View>
      <Pressable
        accessibilityHint="長押しで連続変更"
        accessibilityLabel={increaseLabel}
        accessibilityRole="button"
        delayLongPress={LONG_PRESS_DELAY}
        disabled={increaseDisabled}
        onLongPress={() => handleLongPress(1)}
        onPress={() => handlePress(1)}
        onPressOut={handlePressOut}
        style={({ pressed }) => [
          styles.button,
          isDark && styles.buttonDark,
          pressed && styles.pressed,
          isDark && pressed && styles.pressedDark,
          increaseDisabled && styles.disabled,
        ]}
      >
        <Text style={[styles.buttonText, isDark && styles.textDark]}>＋</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "center", gap: 12 },
  button: {
    width: 44,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: "#e2e8f0",
  },
  buttonDark: { backgroundColor: "#303846" },
  pressed: { backgroundColor: "#cbd5e1" },
  pressedDark: { backgroundColor: "#475569" },
  disabled: { opacity: 0.4 },
  buttonText: { color: "#334155", fontSize: 21, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  inputGroup: {
    flexShrink: 1,
    minWidth: 78,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#fff",
  },
  inputGroupDark: { borderColor: "#475569", backgroundColor: "#202631" },
  input: {
    flexShrink: 1,
    minWidth: 36,
    paddingVertical: 0,
    color: "#0f172a",
    fontSize: 17,
    fontWeight: "700",
    textAlign: "right",
  },
  suffix: { flexShrink: 0, color: "#475569", fontSize: 13, fontWeight: "600" },
});
