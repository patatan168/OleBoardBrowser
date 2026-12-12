import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { Modal } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import { TutorialPractice } from "./TutorialPractice";
import { useTutorial } from "./useTutorial";

export type TutorialSettingsBinding = {
  settings: InteractionSettings;
  onSave: (settings: InteractionSettings) => Promise<void>;
  load: () => Promise<void>;
};
const TutorialSettingsConnection = createContext<((binding: TutorialSettingsBinding) => void) | null>(null);

/** ホームと同じ設定・保存キューを案内へ接続し、変更を通常画面にも即時反映する。 */
export function useBindTutorialSettings(binding: TutorialSettingsBinding) {
  const connect = use(TutorialSettingsConnection);
  const { settings, onSave, load } = binding;
  useEffect(() => {
    connect?.({ settings, onSave, load });
  }, [connect, settings, onSave, load]);
}

const TutorialContext = createContext<(() => void) | null>(null);
const TutorialVisibleContext = createContext(true);

/** 初回判定中と案内表示中は、背後の初期設定モーダルを抑止する。 */
export function useTutorialBlockingSetup() {
  return use(TutorialVisibleContext);
}

/** 任意のサイドメニューから、操作チュートリアルを最初から開く。 */
export function useOpenTutorial() {
  const open = use(TutorialContext);
  if (!open) throw new Error("TutorialProviderが必要です");
  return open;
}

/** 初回表示と再表示を管理し、終了時に練習の状態・入力内容を破棄する。 */
export function TutorialProvider({ children }: { children: ReactNode }) {
  const { visible, ready, saving, error, open, dismiss } = useTutorial();
  const [settingsBinding, setSettingsBinding] = useState<TutorialSettingsBinding | null>(null);
  return (
    <TutorialSettingsConnection value={setSettingsBinding}>
      <TutorialContext value={open}>
        <TutorialVisibleContext value={!ready || visible}>
          {children}
          {visible ? (
            <Modal visible animationType="slide" onRequestClose={() => void dismiss()}>
              <GestureHandlerRootView style={{ flex: 1 }}>
                <TutorialPractice
                  saving={saving}
                  error={error}
                  onDismiss={() => void dismiss()}
                  settingsBinding={settingsBinding}
                />
              </GestureHandlerRootView>
            </Modal>
          ) : null}
        </TutorialVisibleContext>
      </TutorialContext>
    </TutorialSettingsConnection>
  );
}
