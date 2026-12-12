/** 設定パネルへ読込・保存状態と再試行を提供する。 */
import { useEffect, useRef, useState } from "react";
import { createSettingsPanelController, type SettingsPanelState } from "@/functions/common/settingsPanelController";

/** 画面の表示期間に合わせて設定を再読込し、非同期処理の寿命を管理する。 */
export function useSettingsPanel<T>(
  visible: boolean,
  label: string,
  load: () => Promise<T>,
  save: (value: T, previous: T) => Promise<T>,
) {
  const callbacks = useRef({ load, save });
  callbacks.current = { load, save };
  const [state, setState] = useState<SettingsPanelState<T>>({ value: null, busy: true, message: null });
  const [controller] = useState(() =>
    createSettingsPanelController(
      label,
      () => callbacks.current.load(),
      (value, previous) => callbacks.current.save(value, previous),
      setState,
    ),
  );
  useEffect(() => {
    if (visible) void controller.open();
    return () => controller.close();
  }, [controller, visible]);
  return {
    settings: state.value,
    saving: state.busy,
    message: state.message,
    setMessage: controller.setMessage,
    retry: controller.open,
    persist: controller.update,
  };
}
