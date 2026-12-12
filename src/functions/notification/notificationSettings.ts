/** アプリ内の返信通知設定と端末への保存を管理する。 */
import { createStoredObjectSettings } from "../common/storedObjectSettings.ts";

export type NotificationSettings = {
  notifyOwnReplies: boolean;
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  notifyOwnReplies: false,
};

/** 保存値を安全な通知設定へ変換し、旧バックアップでは初期値を補う。 */
export function normalizeNotificationSettings(value: unknown): NotificationSettings {
  if (!value || typeof value !== "object") return DEFAULT_NOTIFICATION_SETTINGS;
  return { notifyOwnReplies: (value as Partial<NotificationSettings>).notifyOwnReplies === true };
}

/** 通知設定を読み込み、編集元を照合して保存する。 */
export const { load: loadNotificationSettings, save: saveNotificationSettings } = createStoredObjectSettings({
  key: "notification-settings-v1",
  label: "通知設定",
  normalize: normalizeNotificationSettings,
});
