import type { OwnReply } from "./ownReplyDetection";

export type OwnReplyNotification = {
  threadUrl: string;
  threadTitle: string;
  replies: readonly OwnReply[];
};

/** WebではOS通知を利用できないため、通知権限を取得しない。 */
export async function requestOwnReplyNotificationPermission(): Promise<boolean> {
  return false;
}

/** WebではバックグラウンドDAT取得が動かないため、返信通知も行わない。 */
export async function presentOwnReplyNotification(_notification: OwnReplyNotification): Promise<void> {}
