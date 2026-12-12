/** バックグラウンドDAT取得の実行とOSへの登録を管理する。 */
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { loadBackgroundDatSettings } from "./backgroundDatSettings";
import { runBackgroundDatSync } from "./backgroundDatSync";

export const BACKGROUND_DAT_TASK_NAME = "background-dat-sync-v1";

if (!TaskManager.isTaskDefined(BACKGROUND_DAT_TASK_NAME)) {
  TaskManager.defineTask(BACKGROUND_DAT_TASK_NAME, async ({ error }) => {
    if (error) return BackgroundTask.BackgroundTaskResult.Failed;
    const controller = new AbortController();
    const expirationSubscription =
      Platform.OS === "ios" ? BackgroundTask.addExpirationListener(() => controller.abort()) : null;
    try {
      const result = await runBackgroundDatSync(undefined, controller.signal);
      const allRequestsFailed =
        result.savedThreads === 0 &&
        (result.failedBoards > 0 || result.failedThreads > 0) &&
        !controller.signal.aborted;
      return allRequestsFailed
        ? BackgroundTask.BackgroundTaskResult.Failed
        : BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    } finally {
      expirationSubscription?.remove();
    }
  });
}

const enqueueRegistration = createSerialTaskQueue();

/** 起動・設定変更・復元からのOS登録を順序付け、各操作の開始時に最新の保存値を読み込む。 */
export function syncBackgroundDatTaskRegistration(): Promise<void> {
  return enqueueRegistration(updateBackgroundDatTaskRegistration);
}

/** 保存設定に合わせ、OSのバックグラウンドタスク登録を更新または解除する。 */
async function updateBackgroundDatTaskRegistration(): Promise<void> {
  if (Platform.OS === "web") return;
  const resolvedSettings = await loadBackgroundDatSettings();
  const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_DAT_TASK_NAME);
  const shouldRegister = resolvedSettings.enabled && resolvedSettings.boards.length > 0;
  if (!shouldRegister) {
    if (registered) await BackgroundTask.unregisterTaskAsync(BACKGROUND_DAT_TASK_NAME);
    return;
  }
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
    throw new Error("端末でバックグラウンド実行が制限されています");
  }
  if (registered) {
    const taskOptions =
      await TaskManager.getTaskOptionsAsync<BackgroundTask.BackgroundTaskOptions>(BACKGROUND_DAT_TASK_NAME);
    if (taskOptions?.minimumInterval === resolvedSettings.intervalMinutes) {
      return;
    }
    await BackgroundTask.unregisterTaskAsync(BACKGROUND_DAT_TASK_NAME);
  }
  await BackgroundTask.registerTaskAsync(BACKGROUND_DAT_TASK_NAME, {
    minimumInterval: resolvedSettings.intervalMinutes,
  });
}
