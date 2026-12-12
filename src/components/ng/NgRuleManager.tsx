/** 掲示板別・共通NGの編集とファイル転送を扱う。 */
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { BoardPicker } from "@/components/common/BoardPicker";
import { FullScreenModal } from "@/components/common/FullScreenModal";
import { RuleOptionButton } from "@/components/common/RuleOptionButton";
import { RuleRowActions } from "@/components/common/RuleRowActions";
import { ruleEditorStyles as editorStyles } from "@/components/common/ruleEditorStyles";
import { useEditableRuleList } from "@/components/common/useEditableRuleList";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import { getIndexedBoardDisplayName, indexBoardOptions } from "@/functions/board/boardDisplay";
import type { Board } from "@/functions/board/fetchBoards";
import { updateEditableRule } from "@/functions/common/updateEditableRule";
import {
  createNgRule,
  mergeNgRules,
  type NgDisplayMode,
  type NgField,
  type NgPatternKind,
  type NgRule,
  type NgRuleDraft,
  type NgRuleSeed,
  type NgScope,
  normalizeNgBoardUrl,
  parseNgRulesExport,
  serializeNgRules,
  validateNgRuleDraft,
} from "@/functions/ng/ngRules";
import { exportNgRulesFile, importNgRulesFile } from "@/functions/ng/ngRuleTransfer";

type Props = {
  visible: boolean;
  rules: readonly NgRule[];
  boards: readonly Board[];
  boardUrl: string | null;
  seed: NgRuleSeed | null;
  onSave: (rules: NgRule[], expected: readonly NgRule[]) => Promise<void>;
  onClose: () => void;
};

const FIELD_OPTIONS: readonly { value: NgField; label: string }[] = [
  { value: "name", label: "名前" },
  { value: "wacchoi", label: "ワッチョイ" },
  { value: "id", label: "ID" },
  { value: "body", label: "本文" },
  { value: "title", label: "スレタイ" },
];

const FIELD_LABELS: Record<NgField, string> = {
  name: "名前",
  wacchoi: "ワッチョイ",
  id: "ID",
  body: "本文",
  title: "スレタイ",
};

/** 長押しレスから最初に編集するNG対象を選ぶ。 */
function getInitialSeedField(seed: NgRuleSeed): NgField {
  if (seed.preferredField) return seed.preferredField;
  if (seed.id) return "id";
  if (seed.wacchoi) return "wacchoi";
  if (seed.name) return "name";
  return "body";
}

/** 長押しレスから指定項目のNGパターン候補を取得する。 */
function getSeedPattern(seed: NgRuleSeed | null, field: NgField): string {
  if (!seed) return "";
  if (seed.preferredField === field && seed.preferredPattern !== undefined) return seed.preferredPattern;
  if (field === "title") return "";
  if (field === "name") return seed.name || "名無しさん";
  return seed[field];
}

/** 掲示板別・共通NGを編集し、閉じている間はルール一覧の生成を省く。 */
export function NgRuleManager({ visible, rules, boards, boardUrl, seed, onSave, onClose }: Props) {
  const { isDark } = useAppTheme();
  const [field, setField] = useState<NgField>("name");
  const [pattern, setPattern] = useState("");
  const [patternKind, setPatternKind] = useState<NgPatternKind>("text");
  const [scope, setScope] = useState<NgScope>(boardUrl ? "board" : "global");
  const [displayMode, setDisplayMode] = useState<NgDisplayMode>("tap-to-reveal");
  const [chain, setChain] = useState(false);
  const [ruleBoardUrl, setRuleBoardUrl] = useState<string | null>(boardUrl);
  const [boardPickerVisible, setBoardPickerVisible] = useState(false);
  const { editingRuleId, setEditingRuleId, message, setMessage, saving, setSaving, toggleRule, deleteRule } =
    useEditableRuleList(rules, onSave, "NGルール", () => {
      setPattern("");
    });

  useEffect(() => {
    if (!visible) return;
    const nextField = seed ? getInitialSeedField(seed) : "name";
    const initialBoardUrl = seed?.boardUrl ?? boardUrl;
    setField(nextField);
    setPattern(getSeedPattern(seed, nextField));
    setPatternKind("text");
    setScope(initialBoardUrl ? "board" : "global");
    setRuleBoardUrl(initialBoardUrl);
    setBoardPickerVisible(false);
    setDisplayMode(nextField === "title" ? "hide" : "tap-to-reveal");
    setChain(false);
    setEditingRuleId(null);
    const extractedCount =
      (seed?.bulkIdentityPatterns?.wacchoi.length ?? 0) + (seed?.bulkIdentityPatterns?.id.length ?? 0);
    setMessage(
      extractedCount > 0
        ? `${seed?.sourceLabel ?? "本文"}から${extractedCount}件を抽出しました`
        : seed
          ? `${seed.sourceLabel ?? `レス ${seed.index}`} からNG条件を作成します`
          : null,
    );
  }, [boardUrl, seed, setEditingRuleId, setMessage, visible]);

  const sortedRules = useMemo(
    () => (visible ? [...rules].sort((left, right) => right.createdAt - left.createdAt) : []),
    [rules, visible],
  );
  const boardByKey = useMemo(
    () =>
      visible
        ? indexBoardOptions(
            boards,
            boardUrl ? [{ url: boardUrl }] : [],
            rules.flatMap((rule) =>
              rule.scope === "board" && rule.boardUrl
                ? [{ url: rule.boardUrl, name: rule.boardName ?? undefined }]
                : [],
            ),
          )
        : indexBoardOptions(),
    [boards, boardUrl, rules, visible],
  );
  const boardOptions = useMemo(() => [...boardByKey.values()], [boardByKey]);
  const bulkIdentityPatterns = seed?.bulkIdentityPatterns;
  const bulkIdentityCount = (bulkIdentityPatterns?.wacchoi.length ?? 0) + (bulkIdentityPatterns?.id.length ?? 0);

  // フックは常に呼び、非表示のまま数千件の行要素を作る処理だけを止める。
  if (!visible) return null;

  /** 選択中の入力内容をNGルールとして追加する。 */
  const addRule = async () => {
    const draft: NgRuleDraft = {
      field,
      pattern,
      patternKind,
      scope,
      boardUrl: scope === "board" ? ruleBoardUrl : null,
      boardName: scope === "board" && ruleBoardUrl ? getIndexedBoardDisplayName(ruleBoardUrl, boardByKey) : null,
      displayMode: field === "title" ? "hide" : displayMode,
      chain: field === "title" ? false : chain,
    };
    const validationError = validateNgRuleDraft(draft);
    if (validationError) {
      setMessage(validationError);
      return;
    }
    setSaving(true);
    try {
      await onSave(updateEditableRule(rules, createNgRule(draft), editingRuleId), rules);
      setPattern("");
      setEditingRuleId(null);
      setMessage(editingRuleId ? "NGルールを更新しました" : "NGルールを追加しました");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "NGルールを保存できませんでした");
    } finally {
      setSaving(false);
    }
  };

  /** 本文から抽出した未登録の識別子を、現在選択中の範囲と表示方法で一括追加する。 */
  const addBulkIdentityRules = async () => {
    if (!bulkIdentityPatterns) return;
    const targetBoardUrl = scope === "board" && ruleBoardUrl ? normalizeNgBoardUrl(ruleBoardUrl) : null;
    if (scope === "board" && !targetBoardUrl) {
      setMessage("板内NGには板URLが必要です");
      return;
    }
    const boardName = targetBoardUrl ? getIndexedBoardDisplayName(targetBoardUrl, boardByKey) : null;
    const candidates = (["wacchoi", "id"] as const).flatMap((candidateField) =>
      bulkIdentityPatterns[candidateField].flatMap((candidate) => {
        const registered = rules.some(
          (rule) =>
            rule.field === candidateField &&
            rule.patternKind === "text" &&
            rule.pattern === candidate &&
            rule.scope === scope &&
            rule.boardUrl === targetBoardUrl,
        );
        return registered ? [] : [{ field: candidateField, pattern: candidate }];
      }),
    );
    if (candidates.length === 0) {
      setMessage("抽出した識別子はすべて登録済みです");
      return;
    }
    setSaving(true);
    try {
      const added = candidates.map((candidate) =>
        createNgRule({
          field: candidate.field,
          pattern: candidate.pattern,
          patternKind: "text",
          scope,
          boardUrl: targetBoardUrl,
          boardName,
          displayMode,
          chain,
        }),
      );
      await onSave([...rules, ...added], rules);
      setMessage(`${added.length}件の識別子NGを追加しました`);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "識別子NGを追加できませんでした");
    } finally {
      setSaving(false);
    }
  };

  /** 全NGルールをJSONファイルとして書き出す。 */
  const exportRules = async () => {
    try {
      const result = await exportNgRulesFile(serializeNgRules(rules));
      if (result === "cancelled") return;
      setMessage("NG設定を書き出しました");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "NG設定を書き出せませんでした");
    }
  };

  /** 選択したJSONファイルを既存NGルールへ追加する。 */
  const importRules = async () => {
    try {
      const contents = await importNgRulesFile();
      if (contents === null) return;
      const imported = parseNgRulesExport(contents);
      await onSave(mergeNgRules(rules, imported), rules);
      setMessage(`${imported.length}件のNGルールをインポートしました`);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "NG設定をインポートできませんでした");
    }
  };

  /** NG対象を切り替え、長押しレスがあれば対応する値を入力する。 */
  const selectField = (nextField: NgField) => {
    setField(nextField);
    if (nextField === "title") {
      setDisplayMode("hide");
      setChain(false);
    }
    if (seed && !editingRuleId) setPattern(getSeedPattern(seed, nextField));
  };

  /** 登録済みルールを追加フォームへ読み込み、編集状態にする。 */
  const editRule = (rule: NgRule) => {
    setField(rule.field);
    setPattern(rule.pattern);
    setPatternKind(rule.patternKind);
    setScope(rule.scope);
    setRuleBoardUrl(rule.boardUrl);
    setDisplayMode(rule.field === "title" ? "hide" : rule.displayMode);
    setChain(rule.field === "title" ? false : rule.chain);
    setEditingRuleId(rule.id);
    setMessage("登録済みルールを編集中です");
  };

  /** ルール編集を取り消して、新規追加フォームへ戻す。 */
  const cancelEdit = () => {
    setEditingRuleId(null);
    setPattern("");
    setRuleBoardUrl(boardUrl);
    setScope(boardUrl ? "board" : "global");
    setChain(false);
    setMessage(null);
  };

  return (
    <FullScreenModal
      appearance="settings"
      visible={visible}
      title={boardPickerVisible ? "NGを設定する板" : "NG設定"}
      closeLabel={boardPickerVisible ? "NGを設定する板の選択から戻る" : "NG設定を閉じる"}
      onClose={boardPickerVisible ? () => setBoardPickerVisible(false) : onClose}
    >
      {boardPickerVisible ? (
        <BoardPicker
          boards={boardOptions}
          onSelect={(selectedBoard) => {
            setRuleBoardUrl(selectedBoard.url);
            setScope("board");
            setBoardPickerVisible(false);
          }}
        />
      ) : (
        <ScrollView contentContainerStyle={editorStyles.content} keyboardShouldPersistTaps="handled">
          <View style={[editorStyles.section, isDark && editorStyles.surfaceDark]}>
            <Text style={[editorStyles.sectionTitle, isDark && editorStyles.textDark]}>NGルールを追加</Text>
            {bulkIdentityPatterns && bulkIdentityCount > 0 && !editingRuleId ? (
              <View style={[styles.bulkSummary, isDark && styles.bulkSummaryDark]}>
                <Text style={[styles.switchTitle, isDark && editorStyles.textDark]}>本文から抽出した識別子</Text>
                <Text style={[styles.description, isDark && editorStyles.secondaryTextDark]}>
                  ワッチョイ {bulkIdentityPatterns.wacchoi.length}件・ID {bulkIdentityPatterns.id.length}件
                </Text>
                <Text style={[styles.description, isDark && editorStyles.secondaryTextDark]}>
                  下で選ぶ適用範囲・表示方法・連鎖設定を全件に適用します
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving || (scope === "board" && !ruleBoardUrl)}
                  onPress={() => void addBulkIdentityRules()}
                  style={({ pressed }) => [
                    styles.bulkPrimaryButton,
                    pressed && styles.pressed,
                    (saving || (scope === "board" && !ruleBoardUrl)) && styles.disabled,
                  ]}
                >
                  <Text style={styles.primaryButtonText}>抽出した{bulkIdentityCount}件を一括追加</Text>
                </Pressable>
              </View>
            ) : null}
            <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>対象</Text>
            <View style={editorStyles.options}>
              {FIELD_OPTIONS.map((option) => (
                <RuleOptionButton
                  key={option.value}
                  label={option.label}
                  selected={field === option.value}
                  onPress={() => selectField(option.value)}
                />
              ))}
            </View>
            <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>パターン</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              multiline={field === "body"}
              value={pattern}
              onChangeText={setPattern}
              placeholder={`${FIELD_LABELS[field]}に含まれる文字列`}
              placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
              style={[styles.input, isDark && editorStyles.inputDark, field === "body" && styles.multilineInput]}
            />
            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={[styles.switchTitle, isDark && editorStyles.textDark]}>正規表現</Text>
                <Text style={[styles.description, isDark && editorStyles.secondaryTextDark]}>
                  OFFの場合は大文字小文字を区別する部分一致です
                </Text>
              </View>
              <Switch
                value={patternKind === "regex"}
                onValueChange={(value) => setPatternKind(value ? "regex" : "text")}
              />
            </View>
            <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>適用範囲</Text>
            <View style={editorStyles.options}>
              <RuleOptionButton
                label="板別"
                selected={scope === "board"}
                disabled={!ruleBoardUrl && !boardUrl && boardOptions.length === 0}
                onPress={() => {
                  setRuleBoardUrl((current) => current ?? boardUrl ?? boardOptions[0]?.url ?? null);
                  setScope("board");
                }}
              />
              <RuleOptionButton
                label="すべての板で共通"
                selected={scope === "global"}
                onPress={() => setScope("global")}
              />
            </View>
            {scope === "board" ? (
              <Pressable
                accessibilityLabel="NGを設定する板を選択"
                accessibilityRole="button"
                disabled={boardOptions.length === 0}
                onPress={() => setBoardPickerVisible(true)}
                style={[
                  styles.boardChoice,
                  isDark && styles.boardChoiceDark,
                  boardOptions.length === 0 && styles.disabled,
                ]}
              >
                <Text numberOfLines={1} style={[styles.boardChoiceName, isDark && editorStyles.textDark]}>
                  {ruleBoardUrl ? getIndexedBoardDisplayName(ruleBoardUrl, boardByKey) : "板を選択"}
                </Text>
                <Text style={[styles.boardChoiceAction, isDark && styles.linkTextDark]}>変更 ›</Text>
              </Pressable>
            ) : null}
            {field === "title" ? (
              <Text style={[styles.titleNgDescription, isDark && editorStyles.secondaryTextDark]}>
                一致したスレッドを板の一覧と板内レス検索から完全に非表示にします。
              </Text>
            ) : (
              <>
                <Text style={[editorStyles.label, isDark && editorStyles.textDark]}>一致したレス</Text>
                <View style={editorStyles.options}>
                  <RuleOptionButton
                    label="タップで表示"
                    selected={displayMode === "tap-to-reveal"}
                    onPress={() => setDisplayMode("tap-to-reveal")}
                  />
                  <RuleOptionButton
                    label="完全非表示"
                    selected={displayMode === "hide"}
                    onPress={() => setDisplayMode("hide")}
                  />
                </View>
                <View style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={[styles.switchTitle, isDark && editorStyles.textDark]}>連鎖NG</Text>
                    <Text style={[styles.description, isDark && editorStyles.secondaryTextDark]}>
                      このルールでNGになったレスへの返信も、元レスと同じ表示方法でNGにします
                    </Text>
                  </View>
                  <Switch value={chain} onValueChange={setChain} />
                </View>
              </>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={() => void addRule()}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, saving && styles.disabled]}
            >
              <Text style={styles.primaryButtonText}>{editingRuleId ? "変更を保存" : "追加"}</Text>
            </Pressable>
            {editingRuleId ? (
              <Pressable accessibilityRole="button" onPress={cancelEdit} style={styles.cancelEditButton}>
                <Text style={[styles.cancelEditText, isDark && editorStyles.secondaryTextDark]}>編集を取り消す</Text>
              </Pressable>
            ) : null}
            {message ? <Text style={[styles.message, isDark && styles.messageDark]}>{message}</Text> : null}
          </View>

          <View style={[editorStyles.section, isDark && editorStyles.surfaceDark]}>
            <Text style={[editorStyles.sectionTitle, isDark && editorStyles.textDark]}>インポート・エクスポート</Text>
            <Text style={[styles.description, isDark && editorStyles.secondaryTextDark]}>
              JSONファイルですべての板別・共通ルールを移行します。インポート時は既存ルールを残します。
            </Text>
            <View style={editorStyles.options}>
              <RuleOptionButton label="インポート" selected={false} onPress={() => void importRules()} />
              <RuleOptionButton label="エクスポート" selected={false} onPress={() => void exportRules()} />
            </View>
          </View>

          <View style={[editorStyles.section, isDark && editorStyles.surfaceDark]}>
            <Text style={[editorStyles.sectionTitle, isDark && editorStyles.textDark]}>
              登録済みルール（{rules.length}件）
            </Text>
            {sortedRules.length === 0 ? (
              <Text style={[styles.empty, isDark && editorStyles.secondaryTextDark]}>NGルールはありません</Text>
            ) : null}
            {sortedRules.map((rule) => (
              <View key={rule.id} style={styles.ruleRow}>
                <View style={styles.ruleContent}>
                  <Text numberOfLines={2} style={[styles.rulePattern, isDark && editorStyles.textDark]}>
                    {rule.pattern}
                  </Text>
                  <Text style={[styles.ruleMeta, isDark && editorStyles.secondaryTextDark]}>
                    {FIELD_LABELS[rule.field]} ・ {rule.patternKind === "regex" ? "正規表現" : "部分一致"} ・{" "}
                    {rule.scope === "global" ? "共通" : "板別"}
                  </Text>
                  {rule.scope === "board" && rule.boardUrl ? (
                    <Text numberOfLines={1} style={[styles.ruleMeta, isDark && editorStyles.secondaryTextDark]}>
                      {getIndexedBoardDisplayName(rule.boardUrl, boardByKey, rule.boardName ?? undefined)}
                    </Text>
                  ) : null}
                  <Text style={[styles.ruleMeta, isDark && editorStyles.secondaryTextDark]}>
                    {rule.field === "title"
                      ? "一致スレッドを非表示"
                      : `${rule.displayMode === "hide" ? "完全非表示" : "タップで表示"} ・ ${rule.chain ? "連鎖ON" : "連鎖OFF"}`}
                  </Text>
                </View>
                <RuleRowActions
                  compact
                  accessibilitySubject={rule.pattern}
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
  input: {
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  multilineInput: { minHeight: 100, textAlignVertical: "top" },
  switchRow: { minHeight: 58, flexDirection: "row", alignItems: "center", marginTop: 10 },
  switchText: { flex: 1, paddingRight: 10 },
  switchTitle: { color: "#0f172a", fontWeight: "700" },
  titleNgDescription: { marginTop: 14, color: "#64748b", fontSize: 12, lineHeight: 18 },
  description: { color: "#64748b", fontSize: 12, lineHeight: 18 },
  boardChoice: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    backgroundColor: "#f8fafc",
  },
  boardChoiceDark: { borderColor: "#475569", backgroundColor: "#202631" },
  boardChoiceName: { flex: 1, minWidth: 0, color: "#0f172a", fontWeight: "700" },
  boardChoiceAction: { marginLeft: 12, color: "#2563eb", fontWeight: "700" },
  primaryButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 18,
    borderRadius: 10,
    backgroundColor: "#2563eb",
  },
  primaryButtonText: { color: "#fff", fontWeight: "700" },
  bulkSummary: { marginBottom: 4, padding: 12, borderRadius: 10, backgroundColor: "#eff6ff", gap: 3 },
  bulkSummaryDark: { backgroundColor: "#172554" },
  bulkPrimaryButton: {
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
    borderRadius: 10,
    backgroundColor: "#2563eb",
  },
  cancelEditButton: { minHeight: 42, alignItems: "center", justifyContent: "center", marginTop: 6 },
  cancelEditText: { color: "#475569", fontWeight: "700" },
  message: { marginTop: 10, color: "#1d4ed8", fontSize: 13 },
  messageDark: { color: LINK_COLORS.dark },
  empty: { color: "#64748b", paddingVertical: 12 },
  ruleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#cbd5e1",
  },
  ruleContent: { flex: 1, minWidth: 0 },
  rulePattern: { color: "#0f172a", fontSize: 14, fontWeight: "700" },
  ruleMeta: { marginTop: 3, color: "#64748b", fontSize: 11 },
  linkTextDark: { color: LINK_COLORS.dark },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.45 },
});
