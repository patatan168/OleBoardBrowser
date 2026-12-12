import { Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { loadNotificationSettings, saveNotificationSettings } from "@/functions/notification/notificationSettings";
import { requestOwnReplyNotificationPermission } from "@/functions/notification/ownReplyNotification";
import { SettingsLoadState } from "./SettingsLoadState";
import { SettingsToggleRow } from "./SettingsToggleRow";
import { useSettingsPanel } from "./useSettingsPanel";

type Props = {
  visible: boolean;
  embedded?: boolean;
};

/** OS権限と独立したアプリ内通知設定を管理する。 */
export function NotificationSettingsPanel({ visible, embedded = false }: Props) {
  const { isDark } = useAppTheme();
  const { settings, saving, message, retry, persist } = useSettingsPanel(
    visible,
    "通知設定",
    loadNotificationSettings,
    saveNotificationSettings,
  );

  /** ONへ変更するときだけOS権限を要求し、許可された設定だけを保存する。 */
  const updateOwnReplyNotification = async (enabled: boolean) => {
    if (!settings) return;
    await persist({ ...settings, notifyOwnReplies: enabled }, async () => {
      if (enabled && !(await requestOwnReplyNotificationPermission())) {
        throw new Error(Platform.OS === "web" ? "Webでは返信通知を利用できません" : "通知が許可されていません");
      }
    });
  };

  if (!settings) {
    return <SettingsLoadState message={message} retry={retry} />;
  }

  const content = (
    <>
      <View style={[settingsPanelStyles.compactCard, isDark && settingsPanelStyles.cardDark]}>
        <SettingsToggleRow
          title="自分のレスへの返信"
          description="定期取得した対象スレッドに、自分のレス番号への新しい返信があると通知します。"
          accessibilityLabel="自分のレスへの返信通知を切り替え"
          disabled={saving}
          onValueChange={(enabled) => void updateOwnReplyNotification(enabled)}
          value={settings.notifyOwnReplies}
        />
        <Text style={[settingsPanelStyles.compactNotice, isDark && settingsPanelStyles.secondaryTextDark]}>
          バックグラウンドDAT取得がONで、板別のスレタイ条件に一致するスレッドが対象です。
        </Text>
      </View>
      {message ? <Text style={[styles.message, isDark && settingsPanelStyles.textDark]}>{message}</Text> : null}
    </>
  );

  if (embedded) return <View style={styles.embeddedContent}>{content}</View>;

  return (
    <ScrollView
      contentContainerStyle={settingsPanelStyles.content}
      style={[settingsPanelStyles.screen, isDark && settingsPanelStyles.screenDark]}
    >
      {content}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  embeddedContent: { gap: 14 },
  message: { color: "#b91c1c", fontSize: 12 },
});
