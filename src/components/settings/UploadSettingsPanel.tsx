import { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import {
  UPLOAD_SERVICES,
  type UploadServiceSelection,
  type UploadSettings,
  validateUploadSettings,
} from "@/functions/upload/uploadSettings";

type Props = {
  settings: UploadSettings;
  onSave: (settings: UploadSettings) => Promise<void>;
};

/** 画像・動画アップロード先、自動切替、サービス別認証情報を設定する。 */
export function UploadSettingsPanel({ settings, onSave }: Props) {
  const { isDark } = useAppTheme();
  const [service, setService] = useState<UploadServiceSelection>(settings.service);
  const [deleteRemoteOnHistoryDelete, setDeleteRemoteOnHistoryDelete] = useState(settings.deleteRemoteOnHistoryDelete);
  const [gyazoAccessToken, setGyazoAccessToken] = useState(settings.gyazoAccessToken);
  const [imgbbApiKey, setImgbbApiKey] = useState(settings.imgbbApiKey);
  const [visibleCredential, setVisibleCredential] = useState<"gyazo" | "imgbb" | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setService(settings.service);
    setDeleteRemoteOnHistoryDelete(settings.deleteRemoteOnHistoryDelete);
    setGyazoAccessToken(settings.gyazoAccessToken);
    setImgbbApiKey(settings.imgbbApiKey);
  }, [settings.deleteRemoteOnHistoryDelete, settings.gyazoAccessToken, settings.imgbbApiKey, settings.service]);

  /** 選択したサービスを端末へ保存する。 */
  const save = async () => {
    if (Platform.OS === "web" && (service === "catbox" || service === "uguu")) {
      setMessage("Web版ではCatbox・Uguuを利用できません。別のサービスを選択してください");
      return;
    }
    const nextSettings = {
      service,
      deleteRemoteOnHistoryDelete,
      gyazoAccessToken: gyazoAccessToken.trim(),
      imgbbApiKey: imgbbApiKey.trim(),
    };
    const validationError = validateUploadSettings(nextSettings);
    if (validationError) {
      setMessage(validationError);
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await onSave(nextSettings);
      setMessage("アップロード設定を保存しました");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "アップロード設定を保存できませんでした");
    } finally {
      setSaving(false);
    }
  };

  const options = [
    {
      id: "auto" as const,
      name: "自動切替",
      retention: Platform.OS === "web" ? "長期2種 → 一時1種" : "長期3種 → 一時2種",
      description:
        Platform.OS === "web"
          ? "設定済みのGyazo・ImgBBを試し、最後にLitterboxへ切り替えます。"
          : "Catboxの後、設定済みのGyazo・ImgBBを試し、最後に一時サービスへ切り替えます。",
      websiteUrl: null,
    },
    ...UPLOAD_SERVICES,
  ];

  return (
    <ScrollView
      contentContainerStyle={[styles.container, isDark && styles.containerDark]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.notice, isDark && styles.noticeDark]}>
        <Text style={[styles.noticeTitle, isDark && styles.textDark]}>長期保存先を優先して自動切替できます</Text>
        <Text style={[styles.noticeText, isDark && styles.secondaryTextDark]}>
          {Platform.OS === "web"
            ? "Web版ではLitterboxを認証不要で使用できます。Gyazo・ImgBBは下で認証情報を設定した場合だけ使用します。"
            : "Catbox・Litterbox・Uguuは認証不要です。Gyazo・ImgBBは下で認証情報を設定した場合だけ使用します。"}
        </Text>
        <Text style={[styles.noticeText, isDark && styles.secondaryTextDark]}>
          {Platform.OS === "web"
            ? "Web版の動画は1件100MBまでで、Litterboxに対応します。Catbox・Uguuは安全な直接送信に未対応です。"
            : "動画は1件100MBまでで、Catbox・Litterbox・Uguuに対応します。Gyazo・ImgBB選択時は動画を送信できません。"}
        </Text>
      </View>

      <View style={styles.options}>
        {options.map((option) => {
          const selected = service === option.id;
          const unavailableOnWeb = Platform.OS === "web" && (option.id === "catbox" || option.id === "uguu");
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: unavailableOnWeb }}
              disabled={saving || unavailableOnWeb}
              key={option.id}
              onPress={() => setService(option.id)}
              style={({ pressed }) => [
                styles.option,
                isDark && styles.cardDark,
                selected && styles.selectedOption,
                isDark && selected && styles.selectedOptionDark,
                unavailableOnWeb && styles.disabled,
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.radio, selected && styles.selectedRadio]}>
                {selected && <View style={styles.dot} />}
              </View>
              <View style={styles.optionText}>
                <View style={styles.optionHeading}>
                  <Text style={[styles.optionName, isDark && styles.textDark]}>{option.name}</Text>
                  <Text style={[styles.retention, isDark && styles.secondaryTextDark]}>{option.retention}</Text>
                </View>
                <Text style={[styles.description, isDark && styles.secondaryTextDark]}>{option.description}</Text>
                {unavailableOnWeb && (
                  <Text style={[styles.notConfigured, isDark && styles.notConfiguredDark]}>
                    Web版では利用できません
                  </Text>
                )}
                {option.id === "gyazo" && (
                  <Text
                    style={[
                      gyazoAccessToken ? styles.configured : styles.notConfigured,
                      isDark && (gyazoAccessToken ? styles.configuredDark : styles.notConfiguredDark),
                    ]}
                  >
                    {gyazoAccessToken ? "Access Token設定済み" : "Access Token未設定"}
                  </Text>
                )}
                {option.id === "imgbb" && (
                  <Text
                    style={[
                      imgbbApiKey ? styles.configured : styles.notConfigured,
                      isDark && (imgbbApiKey ? styles.configuredDark : styles.notConfiguredDark),
                    ]}
                  >
                    {imgbbApiKey ? "APIキー設定済み" : "APIキー未設定"}
                  </Text>
                )}
                {option.websiteUrl && (
                  <Text
                    accessibilityRole="link"
                    onPress={(event) => {
                      event.stopPropagation();
                      void openExternalUrl(option.websiteUrl);
                    }}
                    style={[styles.link, isDark && styles.linkDark]}
                  >
                    サービスサイトを開く
                  </Text>
                )}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.deleteSettingCard, isDark && styles.cardDark]}>
        <View style={styles.deleteSettingText}>
          <Text style={[styles.optionName, isDark && styles.textDark]}>履歴削除時にアップロード先からも削除</Text>
          <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
            対応サービスはGyazoです。未対応サービスは端末内の履歴だけを削除します。
          </Text>
        </View>
        <Switch
          accessibilityLabel="履歴削除時にアップロード先の画像も削除"
          disabled={saving}
          onValueChange={setDeleteRemoteOnHistoryDelete}
          trackColor={{ false: isDark ? "#475569" : "#cbd5e1", true: isDark ? "#1d4ed8" : "#93c5fd" }}
          thumbColor={deleteRemoteOnHistoryDelete ? "#2563eb" : isDark ? "#cbd5e1" : "#f8fafc"}
          value={deleteRemoteOnHistoryDelete}
        />
      </View>

      <View style={[styles.credentialCard, isDark && styles.cardDark]}>
        <View style={styles.optionHeading}>
          <Text style={[styles.optionName, isDark && styles.textDark]}>Gyazo Access Token</Text>
          <Text
            onPress={() => setVisibleCredential((current) => (current === "gyazo" ? null : "gyazo"))}
            style={[styles.link, isDark && styles.linkDark]}
          >
            {visibleCredential === "gyazo" ? "隠す" : "表示"}
          </Text>
        </View>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          editable={!saving}
          onChangeText={setGyazoAccessToken}
          placeholder="Gyazo Access Token"
          placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
          secureTextEntry={visibleCredential !== "gyazo"}
          style={[styles.input, isDark && styles.inputDark]}
          value={gyazoAccessToken}
        />
        <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
          Gyazoの開発者ページでアプリを登録し、テスト用Access Tokenを発行します。
        </Text>
        <View style={styles.credentialActions}>
          <Text
            accessibilityRole="link"
            onPress={() => void openExternalUrl("https://gyazo.com/oauth/applications")}
            style={[styles.link, isDark && styles.linkDark]}
          >
            Gyazoの発行ページを開く
          </Text>
          {gyazoAccessToken.length > 0 && (
            <Text onPress={() => setGyazoAccessToken("")} style={[styles.deleteLink, isDark && styles.dangerTextDark]}>
              入力を消去
            </Text>
          )}
        </View>
      </View>

      <View style={[styles.credentialCard, isDark && styles.cardDark]}>
        <View style={styles.optionHeading}>
          <Text style={[styles.optionName, isDark && styles.textDark]}>ImgBB APIキー</Text>
          <Text
            onPress={() => setVisibleCredential((current) => (current === "imgbb" ? null : "imgbb"))}
            style={[styles.link, isDark && styles.linkDark]}
          >
            {visibleCredential === "imgbb" ? "隠す" : "表示"}
          </Text>
        </View>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          editable={!saving}
          onChangeText={setImgbbApiKey}
          placeholder="ImgBB API key"
          placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
          secureTextEntry={visibleCredential !== "imgbb"}
          style={[styles.input, isDark && styles.inputDark]}
          value={imgbbApiKey}
        />
        <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
          ImgBB APIページでアカウントにログインし、APIキーを取得します。
        </Text>
        <View style={styles.credentialActions}>
          <Text
            accessibilityRole="link"
            onPress={() => void openExternalUrl("https://api.imgbb.com/")}
            style={[styles.link, isDark && styles.linkDark]}
          >
            ImgBBの発行ページを開く
          </Text>
          {imgbbApiKey.length > 0 && (
            <Text onPress={() => setImgbbApiKey("")} style={[styles.deleteLink, isDark && styles.dangerTextDark]}>
              入力を消去
            </Text>
          )}
        </View>
      </View>

      <Text style={[styles.storageNotice, isDark && styles.secondaryTextDark]}>
        {Platform.OS === "web"
          ? "Webでは認証情報をブラウザの端末内保存領域へ保存します。共有端末では使用しないでください。"
          : "認証情報は端末の暗号化された保存領域へ保存します。"}
      </Text>

      <Text style={[styles.warning, isDark && styles.warningDark]}>
        無料の外部サービスのため、保存期間・容量・提供状況は保証されません。重要な画像は手元にも保存してください。
      </Text>
      {message && (
        <Text
          style={[
            message.includes("保存しました") ? styles.success : styles.error,
            isDark && (message.includes("保存しました") ? styles.successDark : styles.errorDark),
          ]}
        >
          {message}
        </Text>
      )}
      <Pressable disabled={saving} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
        <Text style={styles.saveButtonText}>{saving ? "保存中…" : "保存"}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  containerDark: { backgroundColor: "#0b0f16" },
  notice: { padding: 14, gap: 5, borderRadius: 16, backgroundColor: "#ecfeff" },
  noticeDark: { backgroundColor: "#14313a", borderWidth: 1, borderColor: "#28505c" },
  noticeTitle: { color: "#155e75", fontSize: 15, fontWeight: "700" },
  noticeText: { color: "#475569", fontSize: 12, lineHeight: 18 },
  options: { gap: 10 },
  deleteSettingCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 16,
    backgroundColor: "#fff",
  },
  deleteSettingText: { flex: 1, minWidth: 0, gap: 6 },
  credentialCard: { padding: 14, gap: 9, borderRadius: 16, backgroundColor: "#fff" },
  cardDark: { backgroundColor: "#171c26", borderColor: "#303846" },
  credentialActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 12,
  },
  option: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    padding: 14,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 16,
    backgroundColor: "#fff",
  },
  selectedOption: { borderColor: "#2563eb", backgroundColor: "#eff6ff" },
  selectedOptionDark: { backgroundColor: "#172554" },
  pressed: { opacity: 0.7 },
  radio: {
    width: 21,
    height: 21,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 11,
  },
  selectedRadio: { borderColor: "#2563eb" },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: "#2563eb" },
  optionText: { flex: 1, minWidth: 0, gap: 6 },
  optionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  optionName: { color: "#0f172a", fontSize: 15, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  retention: { color: "#475569", fontSize: 11, fontWeight: "700" },
  description: { color: "#64748b", fontSize: 12, lineHeight: 18 },
  configured: { color: "#166534", fontSize: 11, fontWeight: "700" },
  configuredDark: { color: FEEDBACK_COLORS.dark.success },
  notConfigured: { color: "#b45309", fontSize: 11, fontWeight: "700" },
  notConfiguredDark: { color: FEEDBACK_COLORS.dark.warning },
  input: {
    padding: 12,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  inputDark: { color: "#f1f5f9", borderColor: "#475569", backgroundColor: "#202631" },
  link: { alignSelf: "flex-start", paddingVertical: 3, color: "#2563eb", fontSize: 12, fontWeight: "600" },
  linkDark: { color: LINK_COLORS.dark },
  deleteLink: { paddingVertical: 3, color: "#dc2626", fontSize: 12, fontWeight: "600" },
  dangerTextDark: { color: FEEDBACK_COLORS.dark.danger },
  storageNotice: { color: "#475569", fontSize: 11, lineHeight: 16 },
  warning: { color: "#92400e", fontSize: 12, lineHeight: 18 },
  warningDark: { color: FEEDBACK_COLORS.dark.warning },
  saveButton: { alignItems: "center", padding: 13, borderRadius: 9, backgroundColor: "#2563eb" },
  saveButtonText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  success: { color: "#166534" },
  successDark: { color: FEEDBACK_COLORS.dark.success },
  error: { color: "#b91c1c" },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
  disabled: { opacity: 0.55 },
});
