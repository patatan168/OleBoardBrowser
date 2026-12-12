/** 板ごとの名前付けルールを編集する。 */
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { BoardPicker } from "@/components/common/BoardPicker";
import { FullScreenModal } from "@/components/common/FullScreenModal";
import { RuleOptionButton } from "@/components/common/RuleOptionButton";
import { RuleRowActions } from "@/components/common/RuleRowActions";
import { ruleEditorStyles as editorStyles } from "@/components/common/ruleEditorStyles";
import { useEditableRuleList } from "@/components/common/useEditableRuleList";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import { getIndexedBoardDisplayName, indexBoardOptions } from "@/functions/board/boardDisplay";
import type { Board } from "@/functions/board/fetchBoards";
import { updateEditableRule } from "@/functions/common/updateEditableRule";
import {
  type BoardResponseAlias,
  createResponseAliasRule,
  type ResponseAliasKind,
  type ResponseAliasPatternKind,
  type ResponseAliasRuleDraft,
  type ResponseAliasSeed,
  validateResponseAliasDraft,
} from "@/functions/thread/responseAliasStorage";

type Props = {
  visible: boolean;
  rules: readonly BoardResponseAlias[];
  boards: readonly Board[];
  boardUrl: string | null;
  seed: ResponseAliasSeed | null;
  onSave: (rules: BoardResponseAlias[], expected: readonly BoardResponseAlias[]) => Promise<void>;
  onClose: () => void;
};

const KIND_LABELS: Record<ResponseAliasKind, string> = { wacchoi: "ワッチョイ", id: "ID", secondaryId: "第2ID" };
const PATTERN_LABELS: Record<ResponseAliasPatternKind, string> = {
  exact: "完全一致",
  text: "部分一致",
  regex: "正規表現",
};

/** 長押しレスから最初に使う識別子を選ぶ。 */
function getSeedIdentity(seed: ResponseAliasSeed | null): { kind: ResponseAliasKind; pattern: string } {
  if (seed?.wacchoi) return { kind: "wacchoi", pattern: seed.wacchoi };
  if (seed?.id && seed.id !== "???") return { kind: "id", pattern: seed.id };
  if (seed?.secondaryId && seed.secondaryId !== "???") return { kind: "secondaryId", pattern: seed.secondaryId };
  return { kind: "id", pattern: "" };
}

/** 選択した識別子に対応する長押しレスの値を返す。 */
function getSeedPattern(seed: ResponseAliasSeed | null, kind: ResponseAliasKind): string {
  const value = seed?.[kind] ?? "";
  return value === "???" ? "" : value;
}

/** 板別名前付けルールの追加、編集、有効化、削除を行う独立画面。 */
export function ResponseAliasRuleManager({ visible, rules, boards, boardUrl, seed, onSave, onClose }: Props) {
  const { isDark } = useAppTheme();
  const initialSeed = getSeedIdentity(seed);
  const [kind, setKind] = useState<ResponseAliasKind>(initialSeed.kind);
  const [pattern, setPattern] = useState(initialSeed.pattern);
  const [patternKind, setPatternKind] = useState<ResponseAliasPatternKind>("exact");
  const [name, setName] = useState("");
  const [ruleBoardUrl, setRuleBoardUrl] = useState<string | null>(seed?.boardUrl ?? boardUrl);
  const [boardPickerVisible, setBoardPickerVisible] = useState(false);
  const { editingRuleId, setEditingRuleId, message, setMessage, saving, setSaving, toggleRule, deleteRule } =
    useEditableRuleList(rules, onSave, "名前付けルール", () => {
      setPattern("");
      setName("");
    });

  useEffect(() => {
    if (!visible) return;
    const nextSeed = getSeedIdentity(seed);
    setKind(nextSeed.kind);
    setPattern(nextSeed.pattern);
    setPatternKind("exact");
    setName("");
    setRuleBoardUrl(seed?.boardUrl ?? boardUrl);
    setBoardPickerVisible(false);
    setEditingRuleId(null);
    setMessage(seed ? `レス ${seed.index} から名前付け条件を作成します` : null);
  }, [boardUrl, seed, setEditingRuleId, setMessage, visible]);

  const boardByKey = useMemo(
    () =>
      visible
        ? indexBoardOptions(
            boards,
            boardUrl ? [{ url: boardUrl }] : [],
            rules.map((rule) => ({ url: rule.boardUrl })),
          )
        : indexBoardOptions(),
    [boardUrl, boards, rules, visible],
  );
  const boardOptions = useMemo(() => [...boardByKey.values()], [boardByKey]);
  const sortedRules = useMemo(
    () => (visible ? [...rules].sort((left, right) => right.createdAt - left.createdAt) : []),
    [rules, visible],
  );
  const secondaryIdAvailable = seed === null || seed.secondaryIdAvailable === true;

  /** 対象を切り替え、長押しレスに対応する識別子を一致パターンへ反映する。 */
  const selectKind = (nextKind: ResponseAliasKind) => {
    setKind(nextKind);
    setPattern(getSeedPattern(seed, nextKind));
  };

  /** 入力中の内容を新規ルールまたは編集中ルールとして保存する。 */
  const saveRule = async () => {
    const draft: ResponseAliasRuleDraft = {
      boardUrl: ruleBoardUrl ?? "",
      kind,
      pattern,
      patternKind,
      name,
    };
    const validationError = validateResponseAliasDraft(draft);
    if (validationError) {
      setMessage(validationError);
      return;
    }
    setSaving(true);
    try {
      await onSave(updateEditableRule(rules, createResponseAliasRule(draft), editingRuleId), rules);
      setPattern("");
      setName("");
      setEditingRuleId(null);
      setMessage(editingRuleId ? "名前付けルールを更新しました" : "名前付けルールを追加しました");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "名前付けルールを保存できませんでした");
    } finally {
      setSaving(false);
    }
  };

  /** 登録済みルールをフォームへ読み込む。 */
  const editRule = (rule: BoardResponseAlias) => {
    setKind(rule.kind);
    setPattern(rule.pattern);
    setPatternKind(rule.patternKind);
    setName(rule.name);
    setRuleBoardUrl(rule.boardUrl);
    setEditingRuleId(rule.id);
    setMessage("登録済みルールを編集中です");
  };

  return (
    <FullScreenModal
      appearance="settings"
      fitTitle={false}
      visible={visible}
      title={boardPickerVisible ? "名前付けする板" : "名前付け設定"}
      closeLabel={boardPickerVisible ? "名前付けする板の選択から戻る" : "名前付け設定を閉じる"}
      onClose={boardPickerVisible ? () => setBoardPickerVisible(false) : onClose}
    >
      {boardPickerVisible ? (
        <BoardPicker
          boards={boardOptions}
          onSelect={(selectedBoard) => {
            setRuleBoardUrl(selectedBoard.url);
            setBoardPickerVisible(false);
          }}
        />
      ) : (
        <ScrollView contentContainerStyle={editorStyles.content} keyboardShouldPersistTaps="handled">
          <View style={[editorStyles.section, isDark && editorStyles.surfaceDark]}>
            <Text style={[editorStyles.sectionTitle, isDark && editorStyles.textDark]}>
              {editingRuleId ? "名前付けルールを編集" : "名前付けルールを追加"}
            </Text>
            <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>板</Text>
            <Pressable
              accessibilityRole="button"
              disabled={boardOptions.length === 0}
              onPress={() => setBoardPickerVisible(true)}
              style={[styles.boardChoice, isDark && styles.boardChoiceDark]}
            >
              <Text numberOfLines={1} style={[styles.boardChoiceName, isDark && editorStyles.textDark]}>
                {ruleBoardUrl ? getIndexedBoardDisplayName(ruleBoardUrl, boardByKey) : "板を選択"}
              </Text>
              <Text style={[styles.boardChoiceAction, isDark && styles.linkTextDark]}>変更 ›</Text>
            </Pressable>
            <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>対象</Text>
            <View style={editorStyles.options}>
              <RuleOptionButton
                compact
                label="ワッチョイ"
                selected={kind === "wacchoi"}
                onPress={() => selectKind("wacchoi")}
              />
              <RuleOptionButton compact label="ID" selected={kind === "id"} onPress={() => selectKind("id")} />
              {secondaryIdAvailable ? (
                <RuleOptionButton
                  compact
                  label="第2ID"
                  selected={kind === "secondaryId"}
                  onPress={() => selectKind("secondaryId")}
                />
              ) : null}
            </View>
            <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>一致パターン</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              value={pattern}
              onChangeText={setPattern}
              placeholder={`${KIND_LABELS[kind]}の文字列`}
              placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
              style={[styles.input, isDark && editorStyles.inputDark]}
            />
            <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>一致方法</Text>
            <View style={editorStyles.options}>
              {(["exact", "text", "regex"] as const).map((value) => (
                <RuleOptionButton
                  compact
                  key={value}
                  label={PATTERN_LABELS[value]}
                  selected={patternKind === value}
                  onPress={() => setPatternKind(value)}
                />
              ))}
            </View>
            <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>表示する名前</Text>
            <TextInput
              maxLength={40}
              value={name}
              onChangeText={setName}
              onSubmitEditing={() => void saveRule()}
              placeholder="例：いつもの人"
              placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
              returnKeyType="done"
              style={[styles.input, isDark && editorStyles.inputDark]}
            />
            <Text style={[styles.description, isDark && editorStyles.secondaryTextDark]}>
              一致したレスでは、マーカー付きの名前を元の名前より前に表示します。
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void saveRule()}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, saving && styles.disabled]}
            >
              <Text style={styles.primaryButtonText}>{editingRuleId ? "変更を保存" : "追加"}</Text>
            </Pressable>
            {editingRuleId ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setEditingRuleId(null);
                  setPattern("");
                  setName("");
                  setMessage(null);
                }}
                style={styles.cancelButton}
              >
                <Text style={[styles.cancelText, isDark && editorStyles.secondaryTextDark]}>編集を取り消す</Text>
              </Pressable>
            ) : null}
            {message ? <Text style={[styles.message, isDark && styles.messageDark]}>{message}</Text> : null}
          </View>

          <View style={[editorStyles.section, isDark && editorStyles.surfaceDark]}>
            <Text style={[editorStyles.sectionTitle, isDark && editorStyles.textDark]}>
              登録済みルール（{rules.length}件）
            </Text>
            {sortedRules.length === 0 ? (
              <Text style={[styles.empty, isDark && editorStyles.secondaryTextDark]}>名前付けルールはありません</Text>
            ) : null}
            {sortedRules.map((rule) => (
              <View key={rule.id} style={styles.ruleRow}>
                <View style={styles.ruleContent}>
                  <Text numberOfLines={1} style={[styles.ruleName, isDark && editorStyles.textDark]}>
                    ［{rule.name}］
                  </Text>
                  <Text numberOfLines={2} style={[styles.rulePattern, isDark && editorStyles.textDark]}>
                    {rule.pattern}
                  </Text>
                  <Text style={[styles.ruleMeta, isDark && editorStyles.secondaryTextDark]}>
                    {KIND_LABELS[rule.kind]} ・ {PATTERN_LABELS[rule.patternKind]} ・{" "}
                    {getIndexedBoardDisplayName(rule.boardUrl, boardByKey)}
                  </Text>
                </View>
                <RuleRowActions
                  disabled={saving}
                  enabled={rule.enabled}
                  onToggle={() => void toggleRule(rule.id)}
                  onEdit={() => editRule(rule)}
                  onDelete={() => void deleteRule(rule.id)}
                />
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </FullScreenModal>
  );
}

const styles = StyleSheet.create({
  linkTextDark: { color: LINK_COLORS.dark },
  boardChoice: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  boardChoiceDark: { borderColor: "#475569", backgroundColor: "#202631" },
  boardChoiceName: { flex: 1, color: "#0f172a", fontSize: 14 },
  boardChoiceAction: { marginLeft: 8, color: "#2563eb", fontWeight: "700" },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  description: { marginTop: 9, color: "#64748b", fontSize: 12, lineHeight: 18 },
  primaryButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
    borderRadius: 10,
    backgroundColor: "#2563eb",
  },
  primaryButtonText: { color: "#fff", fontWeight: "700" },
  cancelButton: { minHeight: 42, alignItems: "center", justifyContent: "center" },
  cancelText: { color: "#64748b", fontWeight: "600" },
  message: { marginTop: 12, color: "#1d4ed8", fontSize: 13 },
  messageDark: { color: "#bfdbfe" },
  empty: { color: "#64748b" },
  ruleRow: {
    minHeight: 74,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#cbd5e1",
  },
  ruleContent: { flex: 1, minWidth: 0 },
  ruleName: { color: "#713f12", fontWeight: "800" },
  rulePattern: { marginTop: 2, color: "#0f172a", fontSize: 14 },
  ruleMeta: { marginTop: 3, color: "#64748b", fontSize: 11 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
});
