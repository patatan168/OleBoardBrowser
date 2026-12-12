/** 開発者設定からレス表示条件と更新時の折り返しを再現する。 */
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import {
  createHeavyScrollTestOptions,
  createOrdinaryScrollTestOptions,
  getResponseLayoutTestCount,
  RESPONSE_LAYOUT_TEST_BODIES,
  RESPONSE_LAYOUT_TEST_HEADERS,
  type ResponseLayoutTestCustomHeader,
  type ResponseLayoutTestOptions,
} from "@/functions/thread/responseLayoutTestData";
import { ResponseDisplaySettingsPanel } from "./ResponseDisplaySettingsPanel";

type Props = {
  initialOptions: ResponseLayoutTestOptions;
  currentSettings: InteractionSettings;
  onOpen: (options: ResponseLayoutTestOptions) => Promise<void>;
};

const CUSTOM_HEADER_FIELDS: readonly (readonly [keyof ResponseLayoutTestCustomHeader, string])[] = [
  ["name", "名前"],
  ["donguri", "どんぐり"],
  ["wacchoi", "ワッチョイ"],
  ["secondaryId", "第2ID（7桁の16進数）"],
  ["date", "日時"],
  ["id", "ID"],
];

/** 架空レスのヘッダー・本文・名付けを組み合わせ、本物のスレッド画面で検証する。 */
export function ResponseLayoutTestPanel({ initialOptions, currentSettings, onOpen }: Props) {
  const { palette, isDark } = useAppTheme();
  const [options, setOptions] = useState(initialOptions);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [displaySettingsVisible, setDisplaySettingsVisible] = useState(false);
  const borderColor = isDark ? "#475569" : "#cbd5e1";
  const count = getResponseLayoutTestCount(options);
  const textStyle = { color: palette.text };
  const fieldStyle = [styles.input, { color: palette.text, borderColor }];

  /** 連打を止めて検証用素材を準備し、設定を閉じてスレッド表示へ移る。 */
  const open = async (mode: "display" | "refresh" | "post" | "scroll" | "heavy" = "display") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onOpen(
        mode === "heavy"
          ? createHeavyScrollTestOptions(options)
          : mode === "scroll"
            ? createOrdinaryScrollTestOptions(options)
            : mode !== "display"
              ? {
                  ...options,
                  refreshHeaderWrap: mode === "refresh",
                  simulatePost: mode === "post",
                  includeMedia: false,
                  alias: "none",
                  ng: "none",
                }
              : { ...options, refreshHeaderWrap: false, simulatePost: false },
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "検証画面を開けませんでした");
    } finally {
      setBusy(false);
    }
  };

  const choice = (label: string, selected: boolean, onPress: () => void, key = label) => (
    <Pressable
      key={key}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      disabled={busy}
      onPress={onPress}
      style={[styles.choice, { borderColor: selected ? "#3b82f6" : borderColor }, selected && styles.selected]}
    >
      <Text style={[textStyle, selected && styles.selectedText]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor }]}>
      <Text style={[styles.title, textStyle]}>レス表示検証</Text>
      <Text style={[styles.description, { color: palette.secondaryText }]}>
        架空のレス・ヘッダー・名付けを組み合わせます。現在の文字サイズ・行間・余白で表示し、戻ると開発者設定へ戻ります。
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="通常文章4000レスの高速スクロール検証"
        disabled={busy}
        onPress={() => void open("scroll")}
        style={styles.expand}
      >
        <Text style={styles.link}>通常文章4000レスの高速スクロール検証</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="画像・AA・長文4000レスの継続スクロール検証"
        disabled={busy}
        onPress={() => void open("heavy")}
        style={styles.expand}
      >
        <Text style={styles.link}>画像・AA・長文4000レスの継続スクロール検証</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => setExpanded(!expanded)} style={styles.expand}>
        <Text style={styles.link}>{expanded ? "検証条件を閉じる" : "検証条件を選ぶ"}</Text>
      </Pressable>
      {expanded ? (
        <>
          <Text style={[styles.label, textStyle]}>ヘッダー</Text>
          <View style={styles.choices}>
            {RESPONSE_LAYOUT_TEST_HEADERS.map((pattern) =>
              choice(
                pattern.label,
                options.header === pattern.id,
                () => setOptions({ ...options, header: pattern.id }),
                `header-${pattern.id}`,
              ),
            )}
          </View>
          {options.header === "custom"
            ? CUSTOM_HEADER_FIELDS.map(([key, label]) => (
                <View key={key}>
                  <Text style={[styles.label, textStyle]}>{label}</Text>
                  <TextInput
                    accessibilityLabel={`検証ヘッダーの${label}`}
                    value={options.customHeader[key]}
                    maxLength={4000}
                    onChangeText={(value) =>
                      setOptions({ ...options, customHeader: { ...options.customHeader, [key]: value } })
                    }
                    style={fieldStyle}
                  />
                </View>
              ))
            : null}
          <Text style={[styles.label, textStyle]}>名付け</Text>
          <View style={styles.choices}>
            {(
              [
                ["none", "名付けなし"],
                ["short", "短い名付け"],
                ["long", "長い名付け"],
                ["custom", "名付けを入力"],
              ] as const
            ).map(([value, label]) =>
              choice(label, options.alias === value, () => setOptions({ ...options, alias: value })),
            )}
          </View>
          {options.alias !== "none" ? (
            <>
              <View style={styles.choices}>
                {(
                  [
                    ["all", "全種類・優先順位"],
                    ["id", "IDに名付け"],
                    ["secondaryId", "第2IDに名付け"],
                    ["wacchoi", "ワッチョイに名付け"],
                  ] as const
                ).map(([value, label]) =>
                  choice(label, options.aliasKind === value, () => setOptions({ ...options, aliasKind: value })),
                )}
              </View>
              <Text style={[styles.description, { color: palette.secondaryText }]}>
                検証中だけ一時ルールを適用します。保存済みの名付け設定は変更しません。
              </Text>
            </>
          ) : null}
          {options.alias === "custom" ? (
            <TextInput
              accessibilityLabel="検証用の名付け"
              value={options.customAlias}
              maxLength={40}
              onChangeText={(customAlias) => setOptions({ ...options, customAlias })}
              style={fieldStyle}
            />
          ) : null}
          <Text style={[styles.label, textStyle]}>NG表示</Text>
          <View style={styles.choices}>
            {(
              [
                ["none", "NGなし"],
                ["hide", "NGを非表示"],
                ["tap-to-reveal", "NGをタップで表示"],
              ] as const
            ).map(([value, label]) => choice(label, options.ng === value, () => setOptions({ ...options, ng: value })))}
          </View>
          <View style={styles.switchRow}>
            <Text style={textStyle}>連鎖NGも検証する</Text>
            <Switch
              accessibilityLabel="連鎖NGも検証する"
              value={options.ngChain}
              disabled={busy || options.ng === "none"}
              onValueChange={(ngChain) => setOptions({ ...options, ngChain })}
            />
          </View>
          <Text style={[styles.description, { color: palette.secondaryText }]}>
            NG有効時は5レスごとにNG対象を置き、その次に返信を置きます。タップ解除による高さの変化も確認できます。
          </Text>
          <Text style={[styles.label, textStyle]}>レス表示設定</Text>
          <Pressable accessibilityRole="button" onPress={() => setDisplaySettingsVisible(true)} style={styles.expand}>
            <Text style={styles.link}>検証用の文字・行間・余白を変更</Text>
          </Pressable>
          {options.displaySettings ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setOptions({ ...options, displaySettings: undefined })}
              style={styles.expand}
            >
              <Text style={styles.link}>現在のアプリ設定に戻す</Text>
            </Pressable>
          ) : null}
          <Text style={[styles.description, { color: palette.secondaryText }]}>
            文字サイズ・行間・余白・空白整理を検証中だけ変更できます。保存済みのレス表示設定とNGルールは変更しません。
          </Text>
          <Text style={[styles.label, textStyle]}>本文</Text>
          <View style={styles.switchRow}>
            <Text style={textStyle}>自作の画像・動画も含める</Text>
            <Switch
              accessibilityLabel="自作の画像・動画も含める"
              value={options.includeMedia}
              disabled={busy}
              onValueChange={(includeMedia) =>
                setOptions({
                  ...options,
                  includeMedia,
                  body:
                    !includeMedia && RESPONSE_LAYOUT_TEST_BODIES.some((p) => p.id === options.body && p.media)
                      ? "mixed"
                      : options.body,
                })
              }
            />
          </View>
          <View style={styles.choices}>
            {RESPONSE_LAYOUT_TEST_BODIES.filter((p) => options.includeMedia || !p.media).map((pattern) =>
              choice(
                pattern.label,
                options.body === pattern.id,
                () => setOptions({ ...options, body: pattern.id }),
                `body-${pattern.id}`,
              ),
            )}
          </View>
          {options.body === "custom" ? (
            <TextInput
              accessibilityLabel="検証用の本文"
              value={options.customBody}
              multiline
              maxLength={20000}
              onChangeText={(customBody) => setOptions({ ...options, customBody })}
              style={[fieldStyle, styles.bodyInput]}
            />
          ) : null}
          <Text style={[styles.label, textStyle]}>組み合わせごとの繰り返し</Text>
          <View style={styles.choices}>
            {[1, 5, 20, 100, ...(["ordinary", "scroll-stress"].includes(options.body) ? [4000] : [])].map((value) =>
              choice(`${value}回`, options.repetitions === value, () => setOptions({ ...options, repetitions: value })),
            )}
          </View>
          <Text style={[styles.description, { color: palette.secondaryText }]}>
            全パターンでは選択したヘッダーと本文の全組み合わせを表示します（最大2000レス）。サンプルは自作で、画像・動画も端末内の素材です。自由入力に外部URLを入れた場合は通常どおり通信します。
          </Text>
        </>
      ) : null}
      <Text style={[styles.description, { color: palette.secondaryText }]}>
        更新検証は7レス目の下に既読線を表示します。「レス更新」で安価件数を増やし、ヘッダー折り返し時の線の位置を確認できます。
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="ヘッダー更新の検証"
        disabled={busy}
        onPress={() => void open("refresh")}
        style={styles.expand}
      >
        <Text style={styles.link}>ヘッダー更新の検証（24レス）</Text>
      </Pressable>
      <Text style={[styles.description, { color: palette.secondaryText }]}>
        投稿検証は「末尾へ」で既読線を表示してから「投稿を再現」を押します。フォームの内容を端末内に追加し、投稿後の移動と既読線を確認できます。掲示板への送信や書き込み履歴への保存は行いません。
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="投稿後の既読線検証"
        disabled={busy}
        onPress={() => void open("post")}
        style={styles.expand}
      >
        <Text style={styles.link}>投稿後の既読線検証（24レス）</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="検証スレッドを開く"
        disabled={busy || count === 0}
        onPress={() => void open()}
        style={[styles.open, (busy || count === 0) && styles.disabled]}
      >
        <Text style={styles.openText}>{busy ? "準備中…" : `検証スレッドを開く（${count}レス）`}</Text>
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Modal
        visible={displaySettingsVisible}
        animationType="slide"
        onRequestClose={() => setDisplaySettingsVisible(false)}
      >
        <OuterThemedSafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="検証条件に戻る"
            onPress={() => setDisplaySettingsVisible(false)}
            style={styles.expand}
          >
            <Text style={[styles.label, textStyle]}>‹ 検証条件に戻る</Text>
          </Pressable>
          <ResponseDisplaySettingsPanel
            settings={options.displaySettings ?? currentSettings}
            onSave={async (displaySettings) => setOptions((current) => ({ ...current, displaySettings }))}
          />
        </OuterThemedSafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 16, gap: 10 },
  title: { fontSize: 16, fontWeight: "700" },
  description: { fontSize: 13, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: "600", marginTop: 8 },
  expand: { paddingVertical: 8 },
  link: { color: "#3b82f6", fontSize: 14, fontWeight: "600" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: "center",
  },
  selected: { backgroundColor: "#2563eb" },
  selectedText: { color: "#fff" },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, minHeight: 44, fontSize: 14 },
  bodyInput: { minHeight: 160, textAlignVertical: "top" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  open: { backgroundColor: "#2563eb", padding: 12, minHeight: 48, borderRadius: 8, alignItems: "center" },
  openText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  disabled: { opacity: 0.5 },
  error: { color: "#dc2626", fontSize: 13 },
});
