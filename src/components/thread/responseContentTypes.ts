/** レス本文の整形・解析で共有する値とキャッシュを定義する。 */
import type { MediaLink } from "@/functions/media/mediaUrl";
import type { ResponseBodyToken } from "@/functions/thread/responseBodyTokens";

/** 板URLとﾜｯﾁｮｲの認識条件ごとに再利用する、レス本文の解析結果と描画ブロック。 */
export type BodyTokenCache = {
  knownBoardUrls: ReadonlySet<string> | null;
  knownWacchois: ReadonlySet<string> | null;
  entries: Map<
    string,
    {
      targetLimit: number;
      asciiArtEnabled: boolean;
      body: string;
      chunks: readonly (readonly ResponseBodyToken[])[];
      tokens: readonly ResponseBodyToken[];
    }
  >;
};

/** AA判定と空白設定を反映した、レス本文の実表示値。 */
export type ResponseDisplay = {
  asciiArtEnabled: boolean;
  body: string;
};

/** レスのハッシュと生本文が一致する間に再利用できるメディアURL一覧。 */
export type MediaLinkCache = Map<string, { body: string; links: readonly MediaLink[] }>;
/** レスのハッシュと生本文が一致する間に再利用できるAA判定。 */
export type AsciiArtDetectionCache = Map<string, { body: string; detected: boolean }>;
/** 現在の検索モードに合わせたテキストをレスのハッシュ別に保持する。 */
export type SearchTextCache = {
  regexMode: boolean;
  texts: ReadonlyMap<string, string>;
};
