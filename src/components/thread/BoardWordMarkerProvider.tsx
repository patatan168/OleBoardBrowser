/** 現在の板の本文マーカーだけを、レス一覧とポップアップへ共有する。 */
import { type ReactNode, useEffect, useId, useMemo } from "react";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { registerRuntimeMemoryCleanup } from "@/functions/common/runtimeMemoryCleanup";
import { getSearchHighlightPalette } from "@/functions/settings/interactionSettings";
import { type BoardWordMarkerSetting, getBoardWordMarkers } from "@/functions/thread/boardWordMarkers";
import { createBodyWordMarkers } from "@/functions/thread/bodyWordMarkers";
import { BoardWordMarkerContext } from "./BoardWordMarkerContext";

/** 板・設定・テーマ変更時だけ照合器を生成し、背景移行と画面終了時に本文キャッシュを解放する。 */
export function BoardWordMarkerProvider({
  boardUrl,
  settings,
  children,
}: {
  boardUrl: string;
  settings: readonly BoardWordMarkerSetting[];
  children: ReactNode;
}) {
  const { isDark } = useAppTheme();
  const id = useId();
  const setting = getBoardWordMarkers(settings, boardUrl);
  const markers = useMemo(
    () =>
      setting?.enabled && setting.words.length
        ? createBodyWordMarkers(
            setting.words,
            getSearchHighlightPalette(setting.color, isDark ? "dark" : "light").backgroundColor,
          )
        : null,
    [setting, isDark],
  );
  useEffect(() => {
    if (!markers) return;
    const unregister = registerRuntimeMemoryCleanup(`board-word-marker:${id}`, markers.clear);
    return () => {
      unregister();
      markers.clear();
    };
  }, [id, markers]);
  return <BoardWordMarkerContext value={markers}>{children}</BoardWordMarkerContext>;
}
