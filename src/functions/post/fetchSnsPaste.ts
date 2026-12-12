/** 共有URLをSNS本文または動画・配信形式へ変換し、取得失敗時は投稿下書きを変更させない。 */
import { Platform } from "react-native";
import { fetchXPostForPaste } from "@/functions/post/fetchXPostPaste";
import { asMetadataRecord, readMetadataUrl } from "@/functions/post/snsPasteHtml";
import { extractSnsPasteMetadata, formatSnsPaste, type SnsPasteMetadata } from "@/functions/post/snsPasteMetadata";
import {
  cleanSnsPasteText,
  isAllowedSnsPasteFetchUrl,
  parseSnsPasteUrl,
  type SnsPasteTarget,
} from "@/functions/post/snsPasteUrl";

const MAX_PAGE_LENGTH = 4 * 1024 * 1024;

/** 取得ページのURL・本文を返す。リダイレクトごとに同じサービスの許可先か検証する。 */
async function fetchPublicMetadata(
  url: string,
  service: SnsPasteTarget["service"],
  signal: AbortSignal,
): Promise<{ body: string; target: SnsPasteTarget | null }> {
  let currentUrl = url;
  for (let hop = 0; hop < 5; hop++) {
    if (!isAllowedSnsPasteFetchUrl(new URL(currentUrl))) throw new Error("対応していない取得先です");
    const requestUrl = Platform.OS === "web" ? `/proxy?url=${encodeURIComponent(currentUrl)}` : currentUrl;
    const response = await fetch(requestUrl, {
      redirect: "manual",
      signal,
      headers: { Accept: "text/html, application/json", "Accept-Language": "en-US,en;q=0.8" },
    });
    const location = response.headers.get(Platform.OS === "web" ? "x-ore-location" : "location");
    if (response.status >= 300 && response.status < 400 && location) {
      const redirected = new URL(location, currentUrl);
      const target = parseSnsPasteUrl(redirected.href);
      if (!target || target.service !== service || !isAllowedSnsPasteFetchUrl(new URL(target.canonicalUrl)))
        throw new Error("公開投稿以外のページへ移動したため取得できませんでした");
      currentUrl = target.canonicalUrl;
      continue;
    }
    if (Platform.OS !== "web" && response.url && response.url !== currentUrl) {
      const finalTarget = parseSnsPasteUrl(response.url);
      if (!finalTarget || finalTarget.service !== service)
        throw new Error("公開投稿以外のページへ移動したため取得できませんでした");
      currentUrl = finalTarget.canonicalUrl;
    }
    if (!response.ok) throw new Error("公開投稿・動画の情報を取得できませんでした");
    if (Number(response.headers.get("content-length")) > MAX_PAGE_LENGTH)
      throw new Error("投稿情報のサイズが上限を超えています");
    const body = await response.text();
    if (body.length > MAX_PAGE_LENGTH) throw new Error("投稿情報のサイズが上限を超えています");
    return { body, target: parseSnsPasteUrl(currentUrl) };
  }
  throw new Error("共有URLの転送が多すぎるため取得できませんでした");
}

/** 公式oEmbedの公開情報を読み、タイトルを返さないTikTokは公開投稿ページを確認する。埋め込みHTMLは実行しない。 */
async function fetchVideoEmbed(target: SnsPasteTarget, signal: AbortSignal): Promise<SnsPasteMetadata> {
  const endpoint = new URL(
    target.service === "tiktok" ? "https://www.tiktok.com/oembed" : "https://www.youtube.com/oembed",
  );
  endpoint.searchParams.set("url", target.canonicalUrl);
  endpoint.searchParams.set("format", "json");
  const { body } = await fetchPublicMetadata(endpoint.href, target.service, signal);
  const embed = asMetadataRecord(JSON.parse(body));
  const title = typeof embed.title === "string" ? embed.title.trim() : "";
  if (target.service === "tiktok" && embed.type === "video" && !title) {
    const page = await fetchPublicMetadata(target.canonicalUrl, target.service, signal);
    return extractSnsPasteMetadata(page.body, target);
  }
  if (!title) throw new Error("動画タイトルを取得できませんでした");
  const thumbnail = readMetadataUrl(embed.thumbnail_url);
  return {
    title,
    description: "",
    authorName: "",
    authorHandle: "",
    publishedAt: "",
    images: thumbnail ? [thumbnail] : [],
    scheduledStart: "",
    liveNow: false,
    ended: false,
  };
}

/** Xは既存の本文・媒体展開を維持し、他サービスは公開ページ/公式oEmbedから指定形式を返す。 */
export async function fetchSnsForPaste(value: string): Promise<string> {
  let target = parseSnsPasteUrl(value);
  if (!target) throw new Error("対応するSNS・動画URLがありません（X・Instagram・YouTube・ニコニコ・Twitch・TikTok）");
  if (target.service === "x") return cleanSnsPasteText(await fetchXPostForPaste(target.canonicalUrl));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    let metadata: SnsPasteMetadata;
    if (target.shortLink) {
      const resolved = await fetchPublicMetadata(target.canonicalUrl, target.service, controller.signal);
      if (!resolved.target || resolved.target.shortLink) throw new Error("共有URLの展開先を確認できませんでした");
      target = { ...resolved.target, pasteUrl: target.pasteUrl };
    }
    if (target.service === "tiktok") {
      metadata = await fetchVideoEmbed(target, controller.signal);
    } else {
      const page = await fetchPublicMetadata(target.canonicalUrl, target.service, controller.signal);
      metadata = extractSnsPasteMetadata(page.body, target);
      if (!metadata.title && target.service === "youtube") {
        const embed = await fetchVideoEmbed(target, controller.signal);
        metadata = { ...metadata, title: embed.title, images: metadata.images.length ? metadata.images : embed.images };
      }
    }
    return cleanSnsPasteText(formatSnsPaste(target, metadata));
  } catch (reason) {
    if (controller.signal.aborted) throw new Error("投稿情報の取得がタイムアウトしました。もう一度お試しください");
    throw reason;
  } finally {
    clearTimeout(timeout);
  }
}
