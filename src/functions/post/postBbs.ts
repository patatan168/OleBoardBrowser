/** 掲示板ごとの投稿送信と応答判定を行い、確認が必要な再送は利用者の操作へ委ねる。 */

import { Buffer } from "buffer";
import * as Device from "expo-device";
import { Platform } from "react-native";
import { getBbsThreadLocation } from "@/functions/board/bbsThreadLocation";
import type { BoardPostInput } from "@/functions/board/boardPostForm";
import { getEddistThreadLocation } from "@/functions/board/eddist";
import {
  createHaruhiPostRequest,
  getHaruhiOfficialPostUrl,
  isHaruhiPostAcceptedRedirect,
} from "@/functions/board/haruhi";
import { createMachiPostRequest } from "@/functions/board/machi";
import { createOpen2chPostRequest } from "@/functions/board/open2ch";
import { createShitarabaPostRequest } from "@/functions/board/shitaraba";
import { decodeHtmlEntities } from "@/functions/common/decodeHtmlEntities";
import { encodeLegacyText } from "@/functions/common/encodeLegacyText";
import { parseExternalHttpUrl } from "@/functions/common/externalUrlPolicy";
import { MAX_PAGE_BYTES, readResponseBytes, readResponseText } from "@/functions/common/readResponseBytes";
import { deleteSensitiveValue, loadSensitiveValue, saveSensitiveValue } from "@/functions/common/sensitiveStorage";
import { fetchDat } from "@/functions/dat/fetchDat";
import {
  getBbsCookieStorageKey,
  getResponseSetCookieHeaders,
  mergeBbsSetCookieHeaders,
} from "@/functions/post/bbsCookie";
import { createBbsCookieConfirmationFields } from "@/functions/post/bbsPostConfirmation";
import { formatDonguriPostMessage, isDonguriPostRetryRequired } from "@/functions/post/donguriPost";
import { clearHaruhiAuthSession, loadHaruhiAuthSession } from "@/functions/post/haruhiAuthStorage";
import { createPostUserAgent } from "@/functions/post/postUserAgent";
import { getBoardPostEncoding } from "../board/boardPostEncoding.ts";
import { type BoardEncoding, getDeclaredEncoding, resolveBoardEncoding } from "../common/boardEncoding.ts";
import { decodeTextBuffer } from "../common/fetchText";
import { encodeIso2022Jp } from "../common/iso2022jp.ts";

const deviceModelIdentifier = typeof Device.modelId === "string" ? Device.modelId : Device.modelName;
const POST_USER_AGENT = createPostUserAgent(Platform.OS, Device.osVersion, deviceModelIdentifier);
const BBS_POST_ERROR_MARKER = /<!--\s*(?:2ch_)?_?X:error\s*-->/iu;
const POST_REJECTION_MESSAGE =
  /(?:書き込[みむ]|書きこ[みむ]|投稿)(?:が|は|に)?(?:できません|できない|失敗)|書き[込こ]めません|書き[込こ]まれません/u;

export type PostInput = BoardPostInput & {
  /** 投稿画面を閉じた場合に、jpnknの投稿前のDAT取得と投稿通信を中止する。 */
  signal?: AbortSignal;
};

export type PostResult = {
  ok: boolean;
  message: string;
  siteUrl: string;
  browserPost?: BrowserPostRequest;
  externalBrowserPost?: ExternalBrowserPostRequest;
  haruhiAuth?: HaruhiAuthRequest;
  /** 同じ投稿内容・確認フィールド・更新Cookieで1回だけ再送する。自動では呼ばない。 */
  retry?: () => Promise<PostResult>;
};

export type HaruhiAuthRequest = {
  url: string;
};

export type ExternalBrowserPostRequest = {
  url: string;
  clipboardText: string;
};

export type BrowserPostRequest = {
  endpoint: string;
  /** Web版がjpnknへ送信する直前に読み込む公式の閲覧ページ。 */
  formUrl: string;
  preloadUrl: string;
  fields: Record<string, string>;
};

/**
 * 掲示板指定の文字コードでフォーム値をapplication/x-www-form-urlencoded形式へ変換する。
 * @param fields CGIへ送信するフォームフィールド。
 * @param encoding フォームの文字コード。
 * @returns 指定文字コードでパーセントエンコードしたフォーム本文。
 */
function encodeForm(fields: Record<string, string>, encoding: BoardEncoding) {
  return Object.entries(fields)
    .map(([key, value]) => {
      const bytes =
        encoding === "UTF-8"
          ? Buffer.from(value, "utf8")
          : encoding === "ISO-2022-JP"
            ? encodeIso2022Jp(value)
            : encodeLegacyText(value, encoding);
      return `${encodeURIComponent(key)}=${percentEncode(bytes)}`;
    })
    .join("&");
}

/**
 * バイト列をフォーム送信用にパーセントエンコードする。
 * @param buffer エンコード対象のバイト列。
 * @returns URLフォーム形式の文字列。
 */
function percentEncode(buffer: Uint8Array) {
  return Array.from(buffer)
    .map((byte) => {
      const character = String.fromCharCode(byte);
      return /[A-Za-z0-9_.~-]/.test(character) ? character : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    })
    .join("");
}

/** HTMLの段落を改行へ変換し、タグと実行用の要素を除いた本文を返す。 */
function messageText(html: string) {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:h[1-6]|p|div|li|tr)\s*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
}

/**
 * bbs.cgiの応答から、タイトルや同一エラー本文の重複を除いたメッセージを抽出する。
 * @param html CGIが返したHTMLまたはテキスト。
 * @returns 確認事項や規約全文を保持したメッセージ。
 */
function extractMessage(html: string) {
  const title = messageText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] ?? "");
  const body = messageText(
    html.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, "").replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi, ""),
  );
  const lines = body.split("\n");
  const errorPrefix = /^(?:ERROR|ＥＲＲＯＲ)(?:\s*[:：]\s*|$)/iu;
  // 見出しが同じ拒否理由を含む場合だけ、直後の重複段落を省く。
  if (errorPrefix.test(lines[0]) && lines[0].replace(errorPrefix, "") === lines[1]) lines.splice(1, 1);
  const message = lines.join("\n");
  if ((errorPrefix.test(title) || POST_REJECTION_MESSAGE.test(title)) && message && !message.includes(title)) {
    return `${title}\n${message}`;
  }
  return message || title || "投稿先から詳細のない応答が返されました";
}

/** jpnknの返信先を板と照合し、公式の閲覧・投稿準備URLを組み立てる。 */
function getJpnknPostLocation(boardUrl: URL, boardId: string, thread: URL | null) {
  if (!thread) {
    const url = `${boardUrl.origin}/${boardId}/`;
    return { siteUrl: url, formUrl: url, threadKey: undefined };
  }
  const match = thread.pathname.match(/^\/test\/read\.cgi\/([^/]+)\/(\d+)(?:\/[^/]*)?\/?$/u);
  if (thread.origin !== boardUrl.origin || thread.username || thread.password || match?.[1] !== boardId) return null;
  const threadKey = match[2];
  const siteUrl = `${boardUrl.origin}/test/read.cgi/${boardId}/${threadKey}/`;
  return { siteUrl, formUrl: `${siteUrl}l1`, threadKey };
}

/**
 * 5ch互換bbs.cgi、したらばwrite.cgi、または認証済みのはるひ板APIへ投稿する。
 * Ronin認証情報は送信しない。
 * @param input 板・スレッドURLと投稿内容。
 * @returns 成否と応答全文、必要に応じて明示リトライ・ブラウザ投稿・初回認証用の情報。
 */
export async function postBbs(input: PostInput): Promise<PostResult> {
  const boardUrl = parseExternalHttpUrl(input.boardUrl);
  if (!boardUrl) {
    return {
      ok: false,
      message: "投稿先には認証情報を含まないHTTP(S)の板URLを指定してください",
      siteUrl: input.boardUrl,
    };
  }
  const boardId = boardUrl.pathname.split("/").filter(Boolean).at(-1);
  if (!boardId) return { ok: false, message: "板URLから板IDを判定できません", siteUrl: input.boardUrl };
  const thread = input.threadUrl === undefined ? null : parseExternalHttpUrl(input.threadUrl);
  if (
    input.threadUrl !== undefined &&
    (!thread || thread.protocol !== boardUrl.protocol || thread.port !== boardUrl.port)
  ) {
    return { ok: false, message: "返信先のスレッドURLが不正です", siteUrl: input.boardUrl };
  }
  const isJpnkn = boardUrl.hostname.endsWith(".jpnkn.com");
  const jpnkn = isJpnkn ? getJpnknPostLocation(boardUrl, boardId, thread) : null;
  if (isJpnkn && !jpnkn) {
    return { ok: false, message: "jpnknの板とスレッドURLが一致しません", siteUrl: input.boardUrl };
  }

  const haruhiRequest = createHaruhiPostRequest(input);
  if (haruhiRequest && Platform.OS === "android") {
    const authSession = await loadHaruhiAuthSession(input.boardUrl);
    if (!authSession) {
      return {
        ok: false,
        haruhiAuth: { url: haruhiRequest.authUrl },
        message: "初回のみ、はるひ板の投稿前確認が必要です。",
        siteUrl: haruhiRequest.referer,
      };
    }

    const response = await fetch(haruhiRequest.endpoint, {
      method: "POST",
      credentials: "omit",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        Cookie: authSession.cookie,
        Referer: haruhiRequest.referer.replace(/#.*$/u, ""),
        "User-Agent": authSession.userAgent,
      },
      body: new URLSearchParams(haruhiRequest.fields).toString(),
    });
    if (isHaruhiPostAcceptedRedirect(response.status)) {
      return {
        ok: true,
        message: "投稿を受け付けました",
        siteUrl: haruhiRequest.referer,
      };
    }
    const responseText = await readResponseText(response);
    const message = extractMessage(responseText);
    const requiresAuthentication = /同意鍵|投稿前確認|WrtAgreementKey|認証が必要/u.test(message);
    if (requiresAuthentication) {
      await clearHaruhiAuthSession(input.boardUrl);
      return {
        ok: false,
        haruhiAuth: { url: haruhiRequest.authUrl },
        message: "はるひ板の認証期限が切れました。もう一度、投稿前確認を行ってください。",
        siteUrl: haruhiRequest.referer,
      };
    }
    const hasError =
      POST_REJECTION_MESSAGE.test(message) || /ＥＲＲＯＲ|ERROR|エラー|拒否|禁止|失敗|不正|invalid/iu.test(message);
    const ok = response.ok && !hasError;
    return {
      ok,
      message: ok ? "投稿を受け付けました" : message,
      siteUrl: haruhiRequest.referer,
    };
  }

  const haruhiOfficialPostUrl = getHaruhiOfficialPostUrl(input.boardUrl, input.threadUrl);
  if (haruhiOfficialPostUrl) {
    return {
      ok: false,
      externalBrowserPost: { url: haruhiOfficialPostUrl, clipboardText: input.message },
      message: "本文をコピーして、はるひ板の公式投稿画面を開きます。認証後に本文欄へ貼り付けてください。",
      siteUrl: haruhiOfficialPostUrl,
    };
  }

  const shitarabaRequest = createShitarabaPostRequest(input);
  const machiRequest = createMachiPostRequest(input);
  const open2chRequest = createOpen2chPostRequest(input);
  const specializedRequest = shitarabaRequest ?? machiRequest ?? open2chRequest;
  const genericReply =
    thread && !specializedRequest && !jpnkn ? (getEddistThreadLocation(thread) ?? getBbsThreadLocation(thread)) : null;
  if (thread && !specializedRequest && !jpnkn && genericReply?.boardUrl !== `${boardUrl.origin}/${boardId}/`) {
    return { ok: false, message: "投稿する板と返信先のスレッドURLが一致しません", siteUrl: input.boardUrl };
  }
  const threadKey = jpnkn?.threadKey ?? genericReply?.threadKey;
  const siteUrl = jpnkn?.siteUrl ?? input.threadUrl ?? input.boardUrl;
  const endpoint = specializedRequest?.endpoint ?? `${boardUrl.origin}/test/bbs.cgi`;
  const fields: Record<string, string> = specializedRequest?.fields ?? {
    bbs: boardId,
    FROM: input.name,
    mail: input.mail,
    MESSAGE: input.message,
    ...(threadKey ? { key: threadKey } : { subject: input.subject ?? "" }),
  };

  if (Platform.OS === "web" && jpnkn) {
    return {
      ok: false,
      browserPost: { endpoint, preloadUrl: siteUrl, formUrl: jpnkn.formUrl, fields },
      message: "jpnknの投稿結果を表示しています。",
      siteUrl,
    };
  }

  if (!specializedRequest) {
    fields.submit = threadKey ? "書き込む" : "新規スレッド作成";
    fields.time = String(Math.floor(Date.now() / 1000) - 10);
  }

  const cookieKey = getBbsCookieStorageKey(boardUrl);
  let cookie = (await loadSensitiveValue(cookieKey)) ?? "";
  const requestUrl = Platform.OS === "web" ? `/proxy?url=${encodeURIComponent(endpoint)}` : endpoint;
  const formEncoding = shitarabaRequest
    ? "EUC-JP"
    : jpnkn || specializedRequest
      ? "Shift_JIS"
      : getBoardPostEncoding(boardUrl);
  const refererUrl = thread ?? boardUrl;
  const postReferer = specializedRequest?.referer ?? `${refererUrl.origin}${refererUrl.pathname}`;
  /** 同一投稿先へ、現在のCookieと指定フィールドを使って1回送信する。 */
  const sendPost = (postFields: Record<string, string>) =>
    fetch(requestUrl, {
      method: "POST",
      credentials: "omit",
      signal: jpnkn ? input.signal : undefined,
      headers: {
        "Content-Type": `application/x-www-form-urlencoded; charset=${formEncoding}`,
        "User-Agent": POST_USER_AGENT,
        ...(Platform.OS === "web" ? { "X-Ore-Referer": postReferer } : { Referer: postReferer }),
        ...(cookie ? (Platform.OS === "web" ? { "X-Ore-Cookie": cookie } : { Cookie: cookie }) : {}),
      },
      body: encodeForm(postFields, formEncoding),
    });

  /** 応答本文とCookie更新を読み取り、次の確認再送へ引き継ぐ。 */
  const consumeResponse = async (response: Response) => {
    if (response.status === 307 || response.status === 308 || response.type === "opaqueredirect") {
      void response.body?.cancel().catch(() => undefined);
      throw new Error("投稿結果を確認できませんでした。再投稿の前に投稿状況を確認してください");
    }
    const buffer = Buffer.from(await readResponseBytes(response, undefined, undefined, undefined, MAX_PAGE_BYTES));
    const nextCookie = mergeBbsSetCookieHeaders(cookie, getResponseSetCookieHeaders(response.headers));
    if (nextCookie !== cookie) {
      cookie = nextCookie;
      if (cookie) await saveSensitiveValue(cookieKey, cookie);
      else await deleteSensitiveValue(cookieKey);
    }
    const declared = getDeclaredEncoding(response.headers.get("content-type"));
    const guessed = declared ?? resolveBoardEncoding(buffer, "auto");
    return { response, body: decodeTextBuffer(buffer, declared ?? (guessed === "Shift_JIS" ? formEncoding : guessed)) };
  };

  /** Androidのjpnkn返信はDATを読み直してから送信し、確認後の再送は利用者の操作を待つ。 */
  const submitOnce = async (postFields: Record<string, string>): Promise<PostResult> => {
    if (Platform.OS === "android" && jpnkn?.threadKey) {
      try {
        await fetchDat(jpnkn.siteUrl, input.signal);
      } catch (reason) {
        if (input.signal?.aborted) throw reason;
        const detail = reason instanceof Error ? `\n${reason.message}` : "";
        return { ok: false, message: `返信先のDATを取得できませんでした。${detail}`, siteUrl };
      }
    }
    if (jpnkn && input.signal?.aborted) throw new DOMException("jpnknの書き込みを中断しました", "AbortError");
    const { response, body } = await consumeResponse(await sendPost(postFields));
    const message = extractMessage(body);
    const confirmationFields = shitarabaRequest ? null : createBbsCookieConfirmationFields(body, postFields);
    const retryRequired =
      confirmationFields !== null ||
      isDonguriPostRetryRequired(message) ||
      /書き込[みむ]確認|クッキー確認|同意してください|(?:もう一度|再度)[、\s]*(?:投稿して|書き込んで)(?:ください|下さい)|(?:リトライ|再試行)してください/u.test(
        message,
      );
    // CGIの失敗マーカーは画面表示用のメッセージ抽出で取り除かれる。
    const hasError =
      BBS_POST_ERROR_MARKER.test(body) ||
      POST_REJECTION_MESSAGE.test(message) ||
      /ＥＲＲＯＲ|ERROR|エラー|拒否|禁止|認証|ログイン/i.test(message);
    const ok = response.status < 400 && !hasError && !retryRequired;
    const httpError =
      jpnkn && response.status >= 400 ? `jpnknへの書き込みに失敗しました (HTTP ${response.status})\n` : "";
    return {
      ok,
      message: ok ? "投稿を受け付けました" : `${httpError}${formatDonguriPostMessage(message)}`,
      siteUrl,
      ...(retryRequired ? { retry: () => submitOnce(confirmationFields ?? postFields) } : {}),
    };
  };
  return submitOnce(fields);
}
