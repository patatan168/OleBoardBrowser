/** 板ごとの本文マーカーを編集し、保存完了後の設定だけを表示へ反映する。 */
import { Host, Switch } from "@expo/ui";
import { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { BoardPicker } from "@/components/common/BoardPicker";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { INPUT_PLACEHOLDER_COLOR } from "@/constants/theme";
import { getBoardDisplayName, getBoardUrlKey, mergeBoardOptions } from "@/functions/board/boardDisplay";
import type { Board } from "@/functions/board/fetchBoards";
import {
  getSearchHighlightPalette,
  RESPONSE_HIGHLIGHT_COLORS,
  type ResponseHighlightColor,
} from "@/functions/settings/interactionSettings";
import {
  type BoardWordMarkerSetting,
  getBoardWordMarkers,
  MAX_BOARD_MARKER_WORD_LENGTH,
  MAX_BOARD_MARKER_WORDS,
} from "@/functions/thread/boardWordMarkers";

type Props = {
  boards: readonly Board[];
  initialBoardUrl: string | null;
  settings: BoardWordMarkerSetting[];
  onSave: (settings: BoardWordMarkerSetting[], displayed: BoardWordMarkerSetting[]) => Promise<void>;
};

/** 板を選び、通常ワード・表示色・有効状態を保存する。検索やレスの表示件数は変更しない。 */
export function WordMarkerSettingsPanel({ boards, initialBoardUrl, settings, onSave }: Props) {
  const { isDark, palette } = useAppTheme();
  const [boardUrl, setBoardUrl] = useState(initialBoardUrl);
  const [picking, setPicking] = useState(false);
  const [word, setWord] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const options = useMemo(
    () =>
      mergeBoardOptions(
        boards,
        initialBoardUrl ? [{ url: initialBoardUrl }] : [],
        settings.map((setting) => ({ url: setting.boardUrl })),
      ),
    [boards, initialBoardUrl, settings],
  );
  const current = boardUrl ? getBoardWordMarkers(settings, boardUrl) : undefined;
  const words = current?.words ?? [];
  const color = current?.color ?? "yellow";

  /** 他の板の設定を保持し、保存競合・失敗時は入力を残して知らせる。 */
  const persist = async (changes: Partial<Pick<BoardWordMarkerSetting, "words" | "color" | "enabled">>) => {
    if (!boardUrl || busy.current) return false;
    const next = { boardUrl: getBoardUrlKey(boardUrl), words, color, enabled: current?.enabled ?? true, ...changes };
    busy.current = true;
    setSaving(true);
    setMessage(null);
    try {
      const others = settings.filter((setting) => setting.boardUrl !== next.boardUrl);
      await onSave(next.words.length ? [...others, next] : others, settings);
      return true;
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "キーワードマーカーを保存できませんでした");
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  /** 新規ワードの追加または編集中のワードの置換を保存する。 */
  const saveWord = async () => {
    const normalized = word.trim();
    if (!normalized || normalized.length > MAX_BOARD_MARKER_WORD_LENGTH) {
      setMessage(`ワードは1〜${MAX_BOARD_MARKER_WORD_LENGTH}文字で入力してください`);
      return;
    }
    if (editingIndex === null && words.length >= MAX_BOARD_MARKER_WORDS) {
      setMessage(`ワードは板ごとに${MAX_BOARD_MARKER_WORDS}件まで登録できます`);
      return;
    }
    if (
      words.some(
        (value, index) => index !== editingIndex && value.toLocaleLowerCase() === normalized.toLocaleLowerCase(),
      )
    ) {
      setMessage("同じワードが登録されています");
      return;
    }
    const next =
      editingIndex === null
        ? [...words, normalized]
        : words.map((value, index) => (index === editingIndex ? normalized : value));
    if (await persist({ words: next })) {
      setWord("");
      setEditingIndex(null);
    }
  };

  /** 保存できた時だけ編集中の入力を解放する。 */
  const deleteWord = async (index: number) => {
    if (await persist({ words: words.filter((_, i) => i !== index) })) {
      setWord("");
      setEditingIndex(null);
    }
  };

  if (picking)
    return (
      <View style={{ flex: 1 }}>
        <Pressable accessibilityRole="button" onPress={() => setPicking(false)} style={styles.card}>
          <Text style={{ color: palette.link }}>板の選択をやめる</Text>
        </Pressable>
        <BoardPicker
          boards={options}
          onSelect={(board) => {
            setBoardUrl(board.url);
            setPicking(false);
            setWord("");
            setEditingIndex(null);
            setMessage(null);
          }}
        />
      </View>
    );
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <Text style={{ color: palette.secondaryText }}>
        板ごとにキーワードを登録すると、レス本文のその言葉にマーカーが付きます。
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="マーカーを設定する板を選ぶ"
        disabled={saving}
        onPress={() => setPicking(true)}
        style={[styles.card, { backgroundColor: palette.surface }]}
      >
        <Text style={{ color: palette.link }}>
          {boardUrl ? getBoardDisplayName(boardUrl, options) : "板を選んで設定する"}　›
        </Text>
      </Pressable>
      {boardUrl ? (
        <View style={[styles.card, { backgroundColor: palette.surface }]}>
          <View style={styles.toggleRow}>
            <Text style={[styles.word, { color: palette.text }]}>この板でマーカーを使う</Text>
            <Host
              matchContents
              colorScheme={isDark ? "dark" : "light"}
              accessible
              accessibilityRole="switch"
              accessibilityLabel="この板でマーカーを使う"
              accessibilityState={{ checked: current?.enabled ?? true, disabled: saving || words.length === 0 }}
              onAccessibilityTap={() => {
                if (!saving && words.length) void persist({ enabled: !(current?.enabled ?? true) });
              }}
            >
              <Switch
                testID="board-word-markers-enabled"
                value={current?.enabled ?? true}
                disabled={saving || words.length === 0}
                onValueChange={(enabled) => {
                  void persist({ enabled });
                }}
              />
            </Host>
          </View>
          <Text style={{ color: palette.text }}>マーカー色</Text>
          <View style={styles.colors}>
            {RESPONSE_HIGHLIGHT_COLORS.map((option) => (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={`マーカー色：${option.label}`}
                accessibilityState={{ checked: color === option.value }}
                disabled={saving || words.length === 0}
                onPress={() => {
                  void persist({ color: option.value as ResponseHighlightColor });
                }}
                style={[
                  styles.choice,
                  {
                    backgroundColor: getSearchHighlightPalette(option.value, isDark ? "dark" : "light").backgroundColor,
                    borderColor: color === option.value ? palette.link : "transparent",
                  },
                ]}
              >
                <Text style={{ color: palette.text }}>{option.label}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            accessibilityLabel="本文マーカーワード"
            placeholder="強調するワード"
            placeholderTextColor={INPUT_PLACEHOLDER_COLOR}
            value={word}
            onChangeText={setWord}
            editable={!saving}
            maxLength={MAX_BOARD_MARKER_WORD_LENGTH}
            onSubmitEditing={() => {
              void saveWord();
            }}
            style={[styles.input, { color: palette.text, borderColor: palette.secondaryText }]}
          />
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => {
              void saveWord();
            }}
            style={[styles.save, { borderColor: palette.link }]}
          >
            <Text style={[styles.saveText, { color: palette.link }]}>
              {saving ? "保存中…" : editingIndex === null ? "ワードを追加" : "ワードを更新"}
            </Text>
          </Pressable>
          {editingIndex !== null ? (
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => {
                setEditingIndex(null);
                setWord("");
              }}
            >
              <Text style={{ color: palette.link }}>編集をやめる</Text>
            </Pressable>
          ) : null}
          <Text style={{ color: palette.secondaryText }}>
            正規表現ではなく入力した文字列で照合し、英字の大文字・小文字は区別しません。検索と重なった箇所は検索色を優先します。
          </Text>
          {words.map((value, index) => (
            <View key={value} style={styles.row}>
              <Text style={[styles.word, { color: palette.text }]}>{value}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`ワード「${value}」を編集`}
                disabled={saving}
                onPress={() => {
                  setWord(value);
                  setEditingIndex(index);
                  setMessage(null);
                }}
              >
                <Text style={{ color: palette.link }}>編集</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`ワード「${value}」を削除`}
                disabled={saving}
                onPress={() => {
                  void deleteWord(index);
                }}
              >
                <Text style={{ color: palette.link }}>削除</Text>
              </Pressable>
            </View>
          ))}
          {words.length === 0 ? (
            <Text style={{ color: palette.secondaryText }}>この板にはワードが登録されていません。</Text>
          ) : null}
        </View>
      ) : null}
      {message ? (
        <Text accessibilityRole="alert" style={{ color: palette.text }}>
          {message}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  card: { borderRadius: 14, padding: 16, gap: 16 },
  colors: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { minHeight: 42, minWidth: 46, padding: 10, borderWidth: 2, borderRadius: 10, alignItems: "center" },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  save: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1 },
  saveText: { fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 48 },
  word: { flex: 1 },
  toggleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 },
});
