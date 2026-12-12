/** 本文の描画部品へ渡す板別マーカーのコンテキスト。ヘッダー描画では参照しない。 */
import { createContext } from "react";
import type { BodyWordMarkers } from "@/functions/thread/bodyWordMarkers";

/** 未設定・無効時はnullとし、通常本文の軽量描画を維持する。 */
export const BoardWordMarkerContext = createContext<BodyWordMarkers | null>(null);
