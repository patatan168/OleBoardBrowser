import { Button, Host, Row } from "@expo/ui";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScrollbarSettingsControls } from "@/components/settings/InteractionSettingsPanel";
import { ResponseDisplaySettingsPanel } from "@/components/settings/ResponseDisplaySettingsPanel";
import { ThemeSettingsPanel } from "@/components/settings/ThemeSettingsPanel";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import {
  ThreadActivityScrollbar,
  type ThreadActivityScrollbarHandle,
} from "@/components/thread/ThreadActivityScrollbar";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import type { TutorialSettingsBinding } from "./TutorialProvider";

const PREVIEW_ROWS = Array.from({ length: 30 }, (_, index) => String(index + 1));
const PAGES = [
  {
    title: "スクロールバーを好みの太さに",
    route: "設定 → 操作",
    body: "＋・−で太さを選び、下のバーをつまんで確かめてください。表示位置や表示のON/OFFも選べます。",
  },
  {
    title: "読みやすいレス表示に",
    route: "設定 → レス表示",
    body: "プレビューを見ながら、本文の文字サイズ・行間・余白を好みに合わせましょう。下へスクロールすると各項目を変更できます。",
  },
  {
    title: "好きなテーマを選ぶ",
    route: "設定 → テーマ",
    body: "自動・ライト・ダークから選べます。自由配色や背景なども、この画面で設定できます。",
  },
] as const;

/** 実際のスクロールバーで太さ・表示位置・ドラッグのしやすさを確認する。 */
function ScrollbarPreview({ settings }: { settings: InteractionSettings }) {
  const { palette } = useAppTheme();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const bar = useRef<ThreadActivityScrollbarHandle>(null);
  const metrics = useRef({ contentHeight: 0, viewportHeight: 0, scrollOffset: 0 });
  /** バーと本文の可視範囲を同じスクロール位置へ同期する。 */
  const updateMetrics = () => {
    const current = metrics.current;
    const first = Math.max(0, Math.min(29, Math.floor(current.scrollOffset / 64)));
    bar.current?.updateResponseMetrics({
      ...current,
      firstVisibleIndex: first,
      lastVisibleIndex: Math.min(29, first + Math.ceil(current.viewportHeight / 64) - 1),
      totalCount: 30,
    });
  };
  const jump = (index: number) => scroll.current?.scrollTo({ y: index * 64, animated: false });
  useEffect(updateMetrics);
  return (
    <View
      style={{
        height: 190,
        flexDirection: settings.threadScrollbarSide === "left" ? "row-reverse" : "row",
        backgroundColor: palette.background,
      }}
    >
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        scrollEventThrottle={16}
        onLayout={(event) => {
          metrics.current.viewportHeight = event.nativeEvent.layout.height;
          updateMetrics();
        }}
        onContentSizeChange={(_, height) => {
          metrics.current.contentHeight = height;
          updateMetrics();
        }}
        onScroll={(event) => {
          metrics.current.scrollOffset = event.nativeEvent.contentOffset.y;
          updateMetrics();
        }}
      >
        {PREVIEW_ROWS.map((number) => (
          <View
            key={number}
            style={{ height: 64, padding: 12, borderBottomWidth: 1, borderColor: palette.secondaryText }}
          >
            <Text style={{ color: palette.text }}>{number}　バーを動かして操作感を確認</Text>
          </View>
        ))}
      </ScrollView>
      {settings.threadScrollbarEnabled ? (
        <ThreadActivityScrollbar
          ref={bar}
          width={settings.threadScrollbarWidth}
          side={settings.threadScrollbarSide}
          positionKey="tutorial-scrollbar"
          positionReady
          trackTapEnabled={settings.threadScrollbarTrackTapEnabled}
          stationaryTouchSlop={settings.threadScrollbarStationaryTouchSlop}
          activityBins={[]}
          referenceMarkers={[]}
          onScrollToIndex={jump}
          onDragEnd={jump}
        />
      ) : null}
    </View>
  );
}

/** 好みを通常の保存キューへ反映する。元の値のままでも各項目を確認して進める。 */
export function TutorialPreferences({
  binding,
  onDismiss,
  saving,
  error: dismissError,
}: {
  binding: TutorialSettingsBinding | null;
  onDismiss: () => void;
  saving: boolean;
  error: string | null;
}) {
  const { palette, isDark } = useAppTheme();
  const [page, setPage] = useState(0);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const load = binding?.load;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 再試行ボタンでも読み込みをやり直す。
  useEffect(() => {
    if (!load) return;
    let active = true;
    setLoadError(null);
    void load()
      .then(() => {
        if (active) setReady(true);
      })
      .catch(() => {
        if (active) setLoadError("設定を読み込めませんでした。再試行してください。");
      });
    return () => {
      active = false;
    };
  }, [load, attempt]);
  /** ホームと同じ保存キューで反映し、保存失敗時は次へ進めず変更をやり直せるようにする。 */
  const save = async (settings: InteractionSettings) => {
    if (!binding) return;
    setPending((value) => value + 1);
    setSaveError(null);
    try {
      await binding.onSave(settings);
    } catch (reason) {
      setSaveError("設定を保存できませんでした。もう一度変更してください。");
      throw reason;
    } finally {
      setPending((value) => value - 1);
    }
  };
  const current = PAGES[page];
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: palette.background }]}>
      <View style={[styles.guide, { borderColor: palette.link, backgroundColor: palette.surface }]}>
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[styles.title, { color: palette.text }]}
        >
          好みの設定　{page + 1} / 3　{current.title}
        </Text>
        <Text style={{ color: palette.secondaryText }}>{current.route}</Text>
        <Text style={{ color: palette.text }}>{current.body}</Text>
        <Text style={{ color: palette.secondaryText }}>
          変更はその場で保存され、終了後も使えます。今の設定が好みなら、そのまま次へ進めます。
        </Text>
      </View>
      {ready && binding ? (
        <View style={styles.root} key={page}>
          {page === 0 ? (
            <ScrollView>
              <ScrollbarPreview settings={binding.settings} />
              <ScrollbarSettingsControls
                settings={binding.settings}
                onChange={(patch) => {
                  void save({ ...binding.settings, ...patch }).catch(() => {});
                }}
              />
            </ScrollView>
          ) : page === 1 ? (
            <ResponseDisplaySettingsPanel settings={binding.settings} onSave={save} />
          ) : (
            <ThemeSettingsPanel />
          )}
        </View>
      ) : (
        <View style={styles.root}>
          <ActivityIndicator />
          {loadError ? (
            <Text accessibilityRole="alert" style={{ color: palette.text }}>
              {loadError}
            </Text>
          ) : null}
        </View>
      )}
      {saveError || dismissError ? (
        <Text accessibilityRole="alert" style={{ color: palette.text }}>
          {saveError || dismissError}
        </Text>
      ) : null}
      <Host matchContents={{ vertical: true }} colorScheme={isDark ? "dark" : "light"} style={{ width: "100%" }}>
        <Row spacing={8}>
          <Button label="終了" variant="text" disabled={saving || pending > 0} onPress={onDismiss} />
          {page > 0 ? <Button label="戻る" disabled={saving || pending > 0} onPress={() => setPage(page - 1)} /> : null}
          {loadError ? (
            <Button label="再試行" onPress={() => setAttempt(attempt + 1)} />
          ) : (
            <Button
              label={page === 2 ? "この設定で完了" : "この設定で次へ"}
              disabled={!ready || saving || pending > 0 || saveError !== null}
              onPress={() => (page === 2 ? onDismiss() : setPage(page + 1))}
            />
          )}
        </Row>
      </Host>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  guide: { padding: 12, gap: 6, borderBottomWidth: 2 },
  title: { fontSize: 17, fontWeight: "700" },
});
