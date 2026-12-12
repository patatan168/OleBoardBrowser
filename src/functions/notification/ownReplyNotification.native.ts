import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { OwnReplyNotification } from "./ownReplyNotification";

const OWN_REPLY_CHANNEL_ID = "own-replies";
const MAX_NOTIFICATION_BODY_LENGTH = 160;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** Androidの通知チャンネルを、権限要求や通知表示より先に作成する。 */
async function ensureOwnReplyNotificationChannel() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(OWN_REPLY_CHANNEL_ID, {
    name: "自分のレスへの返信",
    description: "自分のレスへ返信があったときに通知します",
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: "default",
  });
}

/**
 * ローカル通知に必要なOS権限を確認し、未決定ならユーザーへ要求する。
 * @returns 通知を表示できる権限がある場合はtrue。
 */
export async function requestOwnReplyNotificationPermission(): Promise<boolean> {
  await ensureOwnReplyNotificationChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/**
 * 同じスレッドで見つかった新着返信を1件のローカル通知へまとめて表示する。
 * @param notification スレッド情報と未通知の返信一覧。
 */
export async function presentOwnReplyNotification(notification: OwnReplyNotification): Promise<void> {
  if (notification.replies.length === 0) return;
  await ensureOwnReplyNotificationChannel();
  const latestReply = notification.replies.at(-1);
  if (!latestReply) return;
  const normalizedBody = latestReply.body.replace(/\s+/gu, " ").trim();
  const excerpt = normalizedBody.slice(0, MAX_NOTIFICATION_BODY_LENGTH);
  const body =
    notification.replies.length === 1
      ? `${latestReply.index}: ${excerpt}`
      : `${notification.replies.length}件の返信があります（最新 ${latestReply.index}: ${excerpt}）`;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: notification.threadTitle || "返信がありました",
      body,
      data: { threadUrl: notification.threadUrl, responseNumber: latestReply.index },
      sound: "default",
    },
    trigger: Platform.OS === "android" ? { channelId: OWN_REPLY_CHANNEL_ID } : null,
  });
}
