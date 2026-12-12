import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "tutorial-dismissed-v1";

/** 初回表示・再表示・終了の保存を管理する。保存失敗時は閉じずに再操作できる。 */
export function useTutorial() {
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const interacted = useRef(false);
  const busy = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void AsyncStorage.getItem(STORAGE_KEY)
      .then((value) => {
        if (mounted.current && !interacted.current) setVisible(value !== "done");
      })
      .catch(() => {
        if (mounted.current && !interacted.current) setVisible(true);
      })
      .finally(() => {
        if (mounted.current) setReady(true);
      });
    return () => {
      mounted.current = false;
    };
  }, []);

  /** 保存状態に関係なく、最初から案内を開く。 */
  const open = useCallback(() => {
    interacted.current = true;
    setError(null);
    setVisible(true);
  }, []);

  /** 完了・終了・端末の戻る操作を記録し、次回の自動表示を止める。 */
  const dismiss = useCallback(async () => {
    if (busy.current) return;
    interacted.current = true;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, "done");
      if (mounted.current) setVisible(false);
    } catch {
      if (mounted.current) setError("終了状態を保存できませんでした。もう一度お試しください。");
    } finally {
      busy.current = false;
      if (mounted.current) setSaving(false);
    }
  }, []);

  return { visible, ready, saving, error, open, dismiss };
}
