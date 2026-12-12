import { AppState, Platform } from "react-native";
import { releaseBoardSoundUri, resolveBoardSoundUri } from "./boardSoundFile";
import type { BoardUpdateSoundSettings } from "./boardUpdateSoundPolicy";
import { loadBoardUpdateSoundSettings } from "./boardUpdateSoundSettings";

const defaultSound = require("../../../assets/sounds/board-new-thread.wav");
let generation = 0;
let disposePlayer: (() => void) | null = null;
let snapshot = { playing: false, error: null as string | null };
const listeners = new Set<() => void>();

/** 再生状態を設定画面へ通知する。 */
function publish(playing: boolean, error: string | null = null) {
  snapshot = { playing, error };
  for (const listener of listeners) listener();
}

/** 試聴・通知のどちらの再生状態も同じ購読先へ反映する。 */
export function subscribeBoardSound(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reactから読み取る安定した再生状態。 */
export function getBoardSoundSnapshot() {
  return snapshot;
}

/** 準備中の再生を含めて中断し、プレーヤーとURIを解放する。 */
export function stopBoardUpdateSound() {
  generation += 1;
  disposePlayer?.();
  disposePlayer = null;
  publish(false);
}

/**
 * 選択音源を1回だけ再生する。試聴ではenabledに関係なく呼べる。
 * @param settings 再生する音源。enabledの判定は通知側で行う。
 * @param options 板切替の有効性判定と、マナーモード中も再生する試聴指定。
 */
export async function playBoardUpdateSound(
  settings: BoardUpdateSoundSettings,
  { isCurrent = () => true, preview = false }: { isCurrent?: () => boolean; preview?: boolean } = {},
) {
  stopBoardUpdateSound();
  const request = generation;
  const valid = () => request === generation && isCurrent() && AppState.currentState === "active";
  let uri: string | null = null;
  try {
    if (!valid()) return;
    publish(true);
    // 通知音がOFFの通常利用では、音声モジュールの初期化を発生させない。
    const { createAudioPlayer, setAudioModeAsync } = await import("expo-audio");
    if (!valid()) return;
    if (settings.customSound) {
      uri = await resolveBoardSoundUri(settings.customSound.id);
      if (!uri) throw new Error("音源が見つかりません。選び直すか標準音に戻してください");
    }
    if (!valid()) {
      releaseBoardSoundUri(uri);
      return;
    }
    await setAudioModeAsync({
      playsInSilentMode: preview,
      shouldPlayInBackground: false,
      interruptionMode: "mixWithOthers",
    });
    if (!valid()) {
      releaseBoardSoundUri(uri);
      return;
    }
    const player = createAudioPlayer(uri ? { uri } : defaultSound, { updateInterval: 100 });
    let disposed = false;
    const subscription = player.addListener("playbackStatusUpdate", (status) => {
      if (request !== generation) return;
      // Androidのマナーモードではplay自体が抑止され、再生終了イベントも届かない。
      // 旧イベントだけで停止せず、ネイティブの現在値でも未再生と確認して解放する。
      const suppressed =
        Platform.OS === "android" &&
        !preview &&
        status.isLoaded &&
        !status.playing &&
        !status.isBuffering &&
        !player.currentStatus.playing;
      if (status.didJustFinish || status.error || suppressed) {
        stopBoardUpdateSound();
        if (status.error) publish(false, "この音源を再生できません。別の音源を選んでください");
      }
    });
    disposePlayer = () => {
      if (disposed) return;
      disposed = true;
      subscription.remove();
      player.remove();
      releaseBoardSoundUri(uri);
    };
    player.loop = false;
    player.play();
  } catch (reason) {
    if (request !== generation) {
      releaseBoardSoundUri(uri);
      return;
    }
    stopBoardUpdateSound();
    releaseBoardSoundUri(uri);
    publish(false, reason instanceof Error ? reason.message : "音源を再生できませんでした");
  } finally {
    if (request === generation && !disposePlayer) publish(false, snapshot.error);
  }
}

/** 新着を検出した更新だけから呼び、設定OFF・古い更新・バックグラウンドでは再生しない。 */
export async function notifyNewBoardThreads(isCurrent: () => boolean) {
  const request = generation;
  const settings = await loadBoardUpdateSoundSettings();
  if (!settings.enabled || request !== generation || !isCurrent() || AppState.currentState !== "active") return;
  await playBoardUpdateSound(settings, { isCurrent });
}

/** バックグラウンド移行とアプリ画面の破棄時に音を止める。 */
export function watchBoardUpdateSoundLifecycle() {
  const subscription = AppState.addEventListener("change", (state) => {
    if (state !== "active") stopBoardUpdateSound();
  });
  return () => {
    subscription.remove();
    stopBoardUpdateSound();
  };
}
