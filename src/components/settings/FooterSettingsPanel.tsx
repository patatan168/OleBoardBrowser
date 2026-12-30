/** 画面別のフッター操作と表示設定をプレビュー付きで編集する。 */
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { FooterMenu, type FooterMenuAction, type FooterMenuIconName } from "@/components/navigation/FooterMenu";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import {
  BOARD_LIST_FOOTER_ACTION_OPTIONS,
  type BoardListFooterAction,
  COMPOSER_FOOTER_ACTION_OPTIONS,
  type ComposerFooterAction,
  DEFAULT_BOARD_LIST_FOOTER_ACTIONS,
  DEFAULT_COMPOSER_FOOTER_ACTIONS,
  DEFAULT_THREAD_FOOTER_ACTIONS,
  DEFAULT_THREAD_LIST_FOOTER_ACTIONS,
  type FooterActionWeights,
  type FooterDisplayMode,
  type InteractionSettings,
  MAX_BOARD_LIST_FOOTER_ACTIONS,
  MAX_COMPOSER_FOOTER_ACTIONS,
  MAX_FOOTER_ACTION_WEIGHT,
  MAX_THREAD_FOOTER_ACTIONS,
  MAX_THREAD_LIST_FOOTER_ACTIONS,
  MIN_BOARD_LIST_FOOTER_ACTIONS,
  MIN_COMPOSER_FOOTER_ACTIONS,
  MIN_FOOTER_ACTION_WEIGHT,
  MIN_THREAD_FOOTER_ACTIONS,
  MIN_THREAD_LIST_FOOTER_ACTIONS,
  REQUIRED_COMPOSER_FOOTER_ACTIONS,
  THREAD_FOOTER_ACTION_OPTIONS,
  THREAD_LIST_FOOTER_ACTION_OPTIONS,
  type ThreadFooterAction,
  type ThreadListFooterAction,
} from "@/functions/settings/interactionSettings";

import { SettingsSegmentedControl } from "./SettingsSegmentedControl";
import { useInteractionSettingsEditor } from "./useInteractionSettingsEditor";

type Props = {
  settings: InteractionSettings;
  onSave: (settings: InteractionSettings) => Promise<void>;
};

type FooterAction = BoardListFooterAction | ComposerFooterAction | ThreadFooterAction | ThreadListFooterAction;

const FOOTER_DISPLAY_MODE_OPTIONS: { value: FooterDisplayMode; label: string }[] = [
  { value: "text", label: "文字" },
  { value: "icon", label: "アイコンのみ" },
];

const FOOTER_PREVIEW_PRESENTATION: Record<
  FooterAction,
  { icon: FooterMenuIconName; label: string; primary?: boolean; tone?: FooterMenuAction["tone"] }
> = {
  refresh: { icon: "refresh", label: "更新" },
  search: { icon: "search", label: "検索" },
  tree: { icon: "tree", label: "ツリー" },
  simple: { icon: "simple", label: "シンプル表示" },
  first: { icon: "first", label: "先頭へ" },
  latest: { icon: "latest", label: "末尾へ" },
  autoScroll: { icon: "autoScroll", label: "自動スクロール" },
  compose: { icon: "compose", label: "書き込む", primary: true },
  history: { icon: "history", label: "閲覧履歴" },
  create: { icon: "create", label: "スレッド作成", primary: true },
  video: { icon: "video", label: "動画", tone: "video" },
  image: { icon: "image", label: "画像", tone: "image" },
  uploadHistory: { icon: "history", label: "履歴" },
  memo: { icon: "memo", label: "メモ帳" },
  submit: { icon: "send", label: "書き込む", primary: true },
  boardHistory: { icon: "history", label: "閲覧履歴" },
  boardRefresh: { icon: "refresh", label: "板更新" },
};

const ignorePreviewPress = () => {};

type FooterCustomizationCardProps<Action extends FooterAction> = {
  actions: Action[];
  description: string;
  displayMode: FooterDisplayMode;
  maximum: number;
  minimum: number;
  onChange: (actions: Action[]) => void;
  onReset: () => void;
  onWeightChange: (action: Action, weight: number) => void;
  options: readonly { label: string; value: Action }[];
  requiredActions?: readonly Action[];
  title: string;
  weights: FooterActionWeights<Action>;
};

/** フッター項目の追加・削除・表示順・横幅と、実表示プレビューを画面種別に依存せず提供する。 */
function FooterCustomizationCard<Action extends FooterAction>({
  actions,
  description,
  displayMode,
  maximum,
  minimum,
  onChange,
  onReset,
  onWeightChange,
  options,
  requiredActions = [],
  title,
  weights,
}: FooterCustomizationCardProps<Action>) {
  const { isDark } = useAppTheme();
  const previewActions: FooterMenuAction[] = actions.map((action) => ({
    key: action,
    ...FOOTER_PREVIEW_PRESENTATION[action],
    onPress: ignorePreviewPress,
    onLongPress: action === "tree" || action === "autoScroll" ? ignorePreviewPress : undefined,
    weight: weights[action] ?? MIN_FOOTER_ACTION_WEIGHT,
  }));

  /** 指定項目を左または右へ1枠移動する。 */
  const moveAction = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= actions.length) return;
    const nextActions = [...actions];
    [nextActions[index], nextActions[nextIndex]] = [nextActions[nextIndex], nextActions[index]];
    onChange(nextActions);
  };

  return (
    <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
      <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>{title}</Text>
      <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
        {description}
      </Text>
      <View
        accessibilityLabel={`${title}のプレビュー`}
        accessibilityRole="summary"
        pointerEvents="none"
        style={[styles.preview, isDark && styles.previewDark]}
      >
        <Text style={[styles.previewLabel, isDark && settingsPanelStyles.secondaryTextDark]}>プレビュー</Text>
        <FooterMenu actions={previewActions} displayMode={displayMode} />
      </View>
      {actions.map((action, index) => {
        const label = options.find((option) => option.value === action)?.label ?? action;
        const canRemove = actions.length > minimum && !requiredActions.includes(action);
        const weight = weights[action] ?? MIN_FOOTER_ACTION_WEIGHT;
        return (
          <View key={action} style={[styles.footerActionRow, isDark && styles.footerActionRowDark]}>
            <View style={styles.footerActionHeader}>
              <Text style={[styles.footerActionLabel, isDark && settingsPanelStyles.textDark]}>
                {index + 1}. {label}
              </Text>
              <View style={styles.footerActionControls}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${label}を左へ移動`}
                  disabled={index === 0}
                  onPress={() => moveAction(index, -1)}
                  style={[
                    styles.smallActionButton,
                    isDark && styles.smallActionButtonDark,
                    index === 0 && styles.disabled,
                  ]}
                >
                  <Text style={[styles.smallActionButtonText, isDark && settingsPanelStyles.textDark]}>↑</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${label}を右へ移動`}
                  disabled={index === actions.length - 1}
                  onPress={() => moveAction(index, 1)}
                  style={[
                    styles.smallActionButton,
                    isDark && styles.smallActionButtonDark,
                    index === actions.length - 1 && styles.disabled,
                  ]}
                >
                  <Text style={[styles.smallActionButtonText, isDark && settingsPanelStyles.textDark]}>↓</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${label}をフッターから削除`}
                  disabled={!canRemove}
                  onPress={() => onChange(actions.filter((current) => current !== action))}
                  style={[styles.removeButton, isDark && styles.removeButtonDark, !canRemove && styles.disabled]}
                >
                  <Text style={[styles.removeButtonText, isDark && styles.removeButtonTextDark]}>削除</Text>
                </Pressable>
              </View>
            </View>
            <View style={styles.footerWeightRow}>
              <Text style={[styles.footerWeightLabel, isDark && settingsPanelStyles.secondaryTextDark]}>横幅比率</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${label}の横幅を狭くする`}
                disabled={weight <= MIN_FOOTER_ACTION_WEIGHT}
                onPress={() => onWeightChange(action, weight - 1)}
                style={[
                  styles.weightButton,
                  isDark && styles.smallActionButtonDark,
                  weight <= MIN_FOOTER_ACTION_WEIGHT && styles.disabled,
                ]}
              >
                <Text style={[styles.weightButtonText, isDark && settingsPanelStyles.textDark]}>−</Text>
              </Pressable>
              <Text style={[styles.weightValue, isDark && settingsPanelStyles.textDark]}>{weight}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${label}の横幅を広くする`}
                disabled={weight >= MAX_FOOTER_ACTION_WEIGHT}
                onPress={() => onWeightChange(action, weight + 1)}
                style={[
                  styles.weightButton,
                  isDark && styles.smallActionButtonDark,
                  weight >= MAX_FOOTER_ACTION_WEIGHT && styles.disabled,
                ]}
              >
                <Text style={[styles.weightButtonText, isDark && settingsPanelStyles.textDark]}>＋</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      <View style={styles.footerAddOptions}>
        {options
          .filter((option) => !actions.includes(option.value))
          .map((option) => {
            const disabled = actions.length >= maximum;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${option.label}をフッターへ追加`}
                disabled={disabled}
                key={option.value}
                onPress={() => onChange([...actions, option.value])}
                style={[styles.addChoiceButton, isDark && styles.addButtonDark, disabled && styles.disabled]}
              >
                <Text style={[styles.addButtonText, isDark && styles.addButtonTextDark]}>＋ {option.label}</Text>
              </Pressable>
            );
          })}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}を初期設定へ戻す`}
        onPress={onReset}
        style={[styles.resetButton, isDark && styles.smallActionButtonDark]}
      >
        <Text style={[styles.resetButtonText, isDark && settingsPanelStyles.secondaryTextDark]}>初期設定に戻す</Text>
      </Pressable>
    </View>
  );
}

/**
 * スレッドとスレッド一覧のフッター表示を、実物プレビューとともに設定する。
 * @param props 現在の操作設定と保存処理。
 * @returns フッター専用設定画面。
 */
export function FooterSettingsPanel({ settings, onSave }: Props) {
  const { isDark } = useAppTheme();
  const { displaySettings, error, update: updateSetting } = useInteractionSettingsEditor(settings, onSave);

  /** スレッドフッターの項目別横幅比率を保存する。 */
  const updateThreadFooterActionWeight = (action: ThreadFooterAction, weight: number) => {
    void updateSetting((current) => ({
      threadFooterActionWeights: { ...current.threadFooterActionWeights, [action]: weight },
    }));
  };

  /** スレッド一覧フッターの項目別横幅比率を保存する。 */
  const updateThreadListFooterActionWeight = (action: ThreadListFooterAction, weight: number) => {
    void updateSetting((current) => ({
      threadListFooterActionWeights: { ...current.threadListFooterActionWeights, [action]: weight },
    }));
  };

  /** 書き込み画面フッターの項目別横幅比率を保存する。 */
  const updateComposerFooterActionWeight = (action: ComposerFooterAction, weight: number) => {
    void updateSetting((current) => ({
      composerFooterActionWeights: { ...current.composerFooterActionWeights, [action]: weight },
    }));
  };

  /** 板一覧フッターの項目別横幅比率を保存する。 */
  const updateBoardListFooterActionWeight = (action: BoardListFooterAction, weight: number) => {
    void updateSetting((current) => ({
      boardListFooterActionWeights: { ...current.boardListFooterActionWeights, [action]: weight },
    }));
  };

  return (
    <ScrollView contentContainerStyle={settingsPanelStyles.container}>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>表示形式</Text>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          板一覧、スレッド一覧、スレッド、書き込み画面のショートカットを、文字またはテーマ色に合うアイコンで表示します。
          横画面の左右配置は、本文の幅を確保するためアイコンのみになります。
        </Text>
        <SettingsSegmentedControl
          options={FOOTER_DISPLAY_MODE_OPTIONS}
          value={displaySettings.footerDisplayMode}
          onChange={(footerDisplayMode) => updateSetting({ footerDisplayMode })}
        />
      </View>
      <FooterCustomizationCard<BoardListFooterAction>
        actions={displaySettings.boardListFooterActions}
        description="板一覧に閲覧履歴と板更新を表示します。板更新できない表示では閲覧履歴だけになります。"
        displayMode={displaySettings.footerDisplayMode}
        maximum={MAX_BOARD_LIST_FOOTER_ACTIONS}
        minimum={MIN_BOARD_LIST_FOOTER_ACTIONS}
        onChange={(boardListFooterActions) => updateSetting({ boardListFooterActions })}
        onReset={() =>
          updateSetting({
            boardListFooterActions: [...DEFAULT_BOARD_LIST_FOOTER_ACTIONS],
            boardListFooterActionWeights: {},
          })
        }
        onWeightChange={updateBoardListFooterActionWeight}
        options={BOARD_LIST_FOOTER_ACTION_OPTIONS}
        title="板一覧フッター"
        weights={displaySettings.boardListFooterActionWeights}
      />
      <FooterCustomizationCard<ThreadListFooterAction>
        actions={displaySettings.threadListFooterActions}
        description="板を開いたスレッド一覧に3〜4個のショートカットを表示します。"
        displayMode={displaySettings.footerDisplayMode}
        maximum={MAX_THREAD_LIST_FOOTER_ACTIONS}
        minimum={MIN_THREAD_LIST_FOOTER_ACTIONS}
        onChange={(threadListFooterActions) => updateSetting({ threadListFooterActions })}
        onReset={() =>
          updateSetting({
            threadListFooterActions: [...DEFAULT_THREAD_LIST_FOOTER_ACTIONS],
            threadListFooterActionWeights: {},
          })
        }
        onWeightChange={updateThreadListFooterActionWeight}
        options={THREAD_LIST_FOOTER_ACTION_OPTIONS}
        title="スレッド一覧フッター"
        weights={displaySettings.threadListFooterActionWeights}
      />
      <FooterCustomizationCard<ThreadFooterAction>
        actions={displaySettings.threadFooterActions}
        description="3〜5個を選び、上下ボタンで並べ替えます。ツリー表示の長押しでシンプル表示を切り替え、自動スクロールの長押しで速度とレス取得間隔を調整できます。"
        displayMode={displaySettings.footerDisplayMode}
        maximum={MAX_THREAD_FOOTER_ACTIONS}
        minimum={MIN_THREAD_FOOTER_ACTIONS}
        onChange={(threadFooterActions) => updateSetting({ threadFooterActions })}
        onReset={() =>
          updateSetting({ threadFooterActions: [...DEFAULT_THREAD_FOOTER_ACTIONS], threadFooterActionWeights: {} })
        }
        onWeightChange={updateThreadFooterActionWeight}
        options={THREAD_FOOTER_ACTION_OPTIONS}
        title="スレッドフッター"
        weights={displaySettings.threadFooterActionWeights}
      />
      <FooterCustomizationCard<ComposerFooterAction>
        actions={displaySettings.composerFooterActions}
        description="書き込み画面に3〜5個のショートカットを表示します。送信は必須です。"
        displayMode={displaySettings.footerDisplayMode}
        maximum={MAX_COMPOSER_FOOTER_ACTIONS}
        minimum={MIN_COMPOSER_FOOTER_ACTIONS}
        onChange={(composerFooterActions) => updateSetting({ composerFooterActions })}
        onReset={() =>
          updateSetting({
            composerFooterActions: [...DEFAULT_COMPOSER_FOOTER_ACTIONS],
            composerFooterActionWeights: {},
          })
        }
        onWeightChange={updateComposerFooterActionWeight}
        options={COMPOSER_FOOTER_ACTION_OPTIONS}
        requiredActions={REQUIRED_COMPOSER_FOOTER_ACTIONS}
        title="書き込み画面フッター"
        weights={displaySettings.composerFooterActionWeights}
      />
      {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  preview: { overflow: "hidden", borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 12 },
  previewDark: { borderColor: "#3b4554" },
  previewLabel: { paddingHorizontal: 12, paddingTop: 9, color: "#64748b", fontSize: 11, fontWeight: "700" },
  footerActionRow: {
    minHeight: 48,
    gap: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: "#dbe3ec",
    borderRadius: 10,
  },
  footerActionRowDark: { borderColor: "#3b4554", backgroundColor: "#151a23" },
  footerActionHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  footerActionLabel: { flex: 1, minWidth: 0, color: "#0f172a", fontSize: 14, fontWeight: "700" },
  footerActionControls: { flexDirection: "row", alignItems: "center", gap: 6 },
  footerWeightRow: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 },
  footerWeightLabel: { marginRight: "auto", color: "#64748b", fontSize: 12, fontWeight: "700" },
  weightButton: {
    width: 38,
    minHeight: 32,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 7,
    backgroundColor: "#f8fafc",
  },
  weightButtonText: { color: "#334155", fontSize: 18, fontWeight: "800" },
  weightValue: { minWidth: 22, color: "#0f172a", textAlign: "center", fontSize: 14, fontWeight: "800" },
  smallActionButton: {
    minWidth: 36,
    minHeight: 34,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 7,
    backgroundColor: "#f8fafc",
  },
  smallActionButtonDark: { borderColor: "#475569", backgroundColor: "#202631" },
  smallActionButtonText: { color: "#334155", fontSize: 16, fontWeight: "800" },
  footerAddOptions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  addChoiceButton: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 9, backgroundColor: "#dbeafe" },
  resetButton: { alignItems: "center", paddingVertical: 9, borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 9 },
  resetButtonText: { color: "#64748b", fontSize: 12, fontWeight: "700" },
  removeButton: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7, backgroundColor: "#fee2e2" },
  removeButtonDark: { backgroundColor: "#450a0a" },
  removeButtonText: { color: "#b91c1c", fontSize: 12, fontWeight: "700" },
  removeButtonTextDark: { color: FEEDBACK_COLORS.dark.danger },
  addButtonDark: { backgroundColor: "#172554" },
  addButtonText: { color: "#1d4ed8", fontWeight: "800" },
  addButtonTextDark: { color: "#dbeafe" },
  disabled: { opacity: 0.4 },
  error: { color: "#b91c1c" },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
});
