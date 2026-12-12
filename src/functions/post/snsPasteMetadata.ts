/** SNS本文と動画・配信情報を公開メタデータから抽出し、掲示板の貼付形式へ揃える。 */
import {
  type MetadataRecord,
  readAssignedMetadata,
  readMetadataAttributes,
  readMetadataUrl,
  readPageMetadata,
  readStructuredMetadata,
  asMetadataRecord as record,
} from "./snsPasteHtml.ts";
import { parseSnsPasteUrl, type SnsPasteTarget } from "./snsPasteUrl.ts";

export type SnsPasteMetadata = {
  title: string;
  description: string;
  authorName: string;
  authorHandle: string;
  publishedAt: string;
  images: string[];
  scheduledStart: string;
  liveNow: boolean;
  ended: boolean;
  upcoming?: boolean;
};

/** JSONの文字列以外を本文として扱わない。 */
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** JSON-LDの型名を単数・配列・完全URLのいずれでも判定する。 */
function hasType(value: MetadataRecord, name: string): boolean {
  const types = Array.isArray(value["@type"]) ? value["@type"] : [value["@type"]];
  return types.some((type) => typeof type === "string" && type.split(/[/#]/).at(-1) === name);
}

/** 画像候補のURLだけを抽出し、署名付きクエリを保ったまま重複を除く。 */
function imageUrls(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return [
    ...new Set(
      values
        .map((item) => readMetadataUrl(typeof item === "string" ? item : record(item).url))
        .filter((url): url is string => url !== null),
    ),
  ];
}

/** 取得できた公開メタデータから基本情報を読み取る。公開日を配信開始予定には使わない。 */
function baseMetadata(html: string, primary: MetadataRecord): SnsPasteMetadata {
  const meta = readPageMetadata(html);
  const authorValue = Array.isArray(primary.author) ? primary.author[0] : primary.author;
  const author = record(authorValue);
  const images = imageUrls(primary.thumbnailUrl ?? primary.image);
  return {
    title: text(primary.name) || meta.get("og:title")?.[0]?.trim() || meta.get("twitter:title")?.[0]?.trim() || "",
    description:
      text(primary.articleBody) ||
      text(primary.caption) ||
      text(primary.description) ||
      meta.get("og:description")?.[0]?.trim() ||
      "",
    authorName: text(author.name) || text(authorValue) || meta.get("author")?.[0]?.trim() || "",
    authorHandle: text(author.alternateName).replace(/^@/, ""),
    publishedAt:
      text(primary.datePublished) ||
      text(primary.dateCreated) ||
      text(primary.uploadDate) ||
      meta.get("article:published_time")?.[0] ||
      "",
    images: images.length > 0 ? images : imageUrls(meta.get("og:image") ?? meta.get("twitter:image") ?? []),
    scheduledStart: "",
    liveNow: false,
    ended: false,
  };
}

/** 本編のBroadcastEventだけから開始予定と終了状態を読み取る。 */
function applyBroadcastMetadata(metadata: SnsPasteMetadata, primary: MetadataRecord) {
  const publications = Array.isArray(primary.publication) ? primary.publication : [primary.publication];
  const broadcast = publications
    .map(record)
    .find((value) => hasType(value, "BroadcastEvent") && value.isLiveBroadcast === true);
  if (!broadcast) return;
  metadata.scheduledStart = text(broadcast.startDate);
  // 未来の終了予定は終了済みではない。配信前判定時に開始・終了の日時を比較する。
  metadata.ended = false;
}

/** YouTubeが本編に付けた配信状態を読み取り、配信終了と開始予定を区別する。 */
function applyYouTubeMetadata(metadata: SnsPasteMetadata, html: string) {
  const player = readAssignedMetadata(html, /(?:var\s+)?ytInitialPlayerResponse\s*=\s*/);
  const details = record(player.videoDetails);
  const microformat = record(record(player.microformat).playerMicroformatRenderer);
  const live = record(microformat.liveBroadcastDetails);
  if (text(details.title)) metadata.title = text(details.title);
  metadata.liveNow = live.isLiveNow === true;
  metadata.ended = Boolean(text(live.endTimestamp));
  metadata.scheduledStart = text(live.startTimestamp) || metadata.scheduledStart;
  metadata.upcoming = details.isUpcoming === true;
  const offline = record(record(record(player.playabilityStatus).liveStreamability).liveStreamabilityRenderer);
  const scheduled = record(offline.offlineSlate).liveStreamOfflineSlateRenderer;
  const timestamp = Number(record(scheduled).scheduledStartTime);
  if (!metadata.scheduledStart && Number.isFinite(timestamp) && timestamp > 0)
    metadata.scheduledStart = new Date(timestamp * 1000).toISOString();
}

/** ニコニコ生放送の公開埋め込みデータから開場時刻ではなく開始予定を読み取る。 */
function applyNicoLiveMetadata(metadata: SnsPasteMetadata, html: string) {
  const tag = [...html.matchAll(/<script\b[^>]*>/gi)].find(
    (match) => readMetadataAttributes(match[0]).get("id") === "embedded-data",
  );
  if (!tag) return;
  try {
    const data = record(JSON.parse(readMetadataAttributes(tag[0]).get("data-props") ?? "{}"));
    const program = record(data.program);
    const seconds = Number(program.beginTime);
    if (Number.isFinite(seconds) && seconds > 0) metadata.scheduledStart = new Date(seconds * 1000).toISOString();
    metadata.liveNow = program.status === "ON_AIR";
    metadata.ended = program.status === "ENDED";
    metadata.upcoming = program.status === "RESERVED";
    if (text(program.title)) metadata.title = text(program.title);
  } catch {
    // 公開meta/JSON-LDの情報を使い、読めない時刻は推測しない。
  }
}

/** TikTokの公開投稿データから対象動画だけを読み取り、署名付きの静止画像URLを保つ。 */
function applyTikTokMetadata(metadata: SnsPasteMetadata, html: string, target: SnsPasteTarget) {
  const script = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].find(
    (match) => readMetadataAttributes(match[1] ?? "").get("id") === "__UNIVERSAL_DATA_FOR_REHYDRATION__",
  );
  if (!script) return;
  // 投稿データが存在する場合は、別動画・非公開投稿のOG情報へ戻さない。
  metadata.title = "";
  metadata.images = [];
  try {
    const scope = record(record(JSON.parse(script[2] ?? "{}")).__DEFAULT_SCOPE__);
    const detail = record(scope["webapp.video-detail"]);
    const item = record(record(detail.itemInfo).itemStruct);
    if (
      detail.statusCode !== 0 ||
      text(item.id) !== new URL(target.canonicalUrl).pathname.split("/").at(-1) ||
      item.privateItem === true ||
      item.secret === true
    )
      return;
    const video = record(item.video);
    metadata.title = text(item.desc);
    metadata.images = imageUrls(video.cover ?? video.originCover);
  } catch {
    // 読めない投稿データからタイトルや画像を推測しない。
  }
}

/** Instagramの公開投稿メタデータから投稿者とキャプションを切り分ける。 */
function applyInstagramMetadata(metadata: SnsPasteMetadata, primary: MetadataRecord) {
  if (/^(?:Instagram|Log in|Login|Sign up)(?:\s*[•|–-].*)?$/i.test(metadata.title)) {
    metadata.description = "";
    return;
  }
  const handle = metadata.title.match(/\(@([\w.]+)\)/)?.[1];
  if (!metadata.authorHandle && handle) metadata.authorHandle = handle;
  const titleAuthor = metadata.title.match(/^(.*?)\s+(?:on Instagram|• Instagram|\(@)/i)?.[1];
  if (!metadata.authorName && titleAuthor) metadata.authorName = titleAuthor.trim();
  if (text(primary.articleBody) || text(primary.caption)) return;
  const caption = metadata.description.match(/(?:^|\s[-–—]\s)([\w.]+) on [\s\S]*?:\s*["“]([\s\S]*)["”]\.?$/i);
  if (caption) {
    metadata.authorHandle ||= caption[1] ?? "";
    metadata.description = caption[2]?.trim() ?? "";
  } else {
    const quoted = metadata.description.match(/^(?:[\s\S]*? on Instagram:\s*)["“]([\s\S]*)["”]\.?$/i);
    if (quoted) metadata.description = quoted[1]?.trim() ?? "";
  }
}

/** 公開HTMLの主対象から貼付情報を抽出する。推薦一覧・引用先の本文は走査しない。 */
export function extractSnsPasteMetadata(html: string, target: SnsPasteTarget): SnsPasteMetadata {
  const entries = readStructuredMetadata(html);
  const primary =
    entries.find((entry) => {
      const source = text(entry.url) || text(entry["@id"]);
      const reference = source ? parseSnsPasteUrl(source) : null;
      if (reference && reference.canonicalUrl !== target.canonicalUrl && reference.pasteUrl !== target.pasteUrl)
        return false;
      return target.kind === "social"
        ? hasType(entry, "SocialMediaPosting") || hasType(entry, "ImageObject") || hasType(entry, "VideoObject")
        : hasType(entry, "VideoObject");
    }) ?? {};
  const metadata = baseMetadata(html, primary);
  applyBroadcastMetadata(metadata, primary);
  if (target.service === "youtube") applyYouTubeMetadata(metadata, html);
  if (target.service === "niconico") applyNicoLiveMetadata(metadata, html);
  if (target.service === "tiktok") applyTikTokMetadata(metadata, html, target);
  if (target.service === "instagram") applyInstagramMetadata(metadata, primary);
  const isTwitchChannel = target.service === "twitch" && /^https:\/\/www\.twitch\.tv\/\w+$/.test(target.canonicalUrl);
  if (isTwitchChannel && !hasType(primary, "VideoObject")) metadata.title = "";
  return metadata;
}

/** 固定タイムゾーンの日本時間へ変換する。不明な日時はnullを返す。 */
function japanDate(value: string): string | null {
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? new Date(timestamp + 9 * 60 * 60 * 1000).toISOString().slice(0, 19).replaceAll("-", "/").replace("T", " ")
    : null;
}

/** SNSは投稿者・本文・媒体・URL、動画はタイトルとURL/サムネイルの2行へ整形する。 */
export function formatSnsPaste(target: SnsPasteTarget, metadata: SnsPasteMetadata, now = Date.now()): string {
  if (target.kind === "video") {
    if (!metadata.title || /^(?:YouTube|Twitch|TikTok|Instagram|ニコニコ動画)$/i.test(metadata.title))
      throw new Error("動画・配信のタイトルを取得できませんでした");
    const start = japanDate(metadata.scheduledStart);
    const upcoming =
      start && !metadata.liveNow && !metadata.ended && (metadata.upcoming || Date.parse(metadata.scheduledStart) > now);
    const prefix = upcoming ? `[${start.slice(0, 10)}  ${start.slice(11, 16)}開始]` : "";
    return `${prefix}${metadata.title.replace(/\s+/g, " ").trim()}\n${[target.pasteUrl, metadata.images[0]].filter(Boolean).join(" ")}`;
  }
  if (!metadata.description || (!metadata.authorName && !metadata.authorHandle))
    throw new Error("SNSの公開投稿本文を取得できませんでした。ログインが必要な投稿には対応していません");
  const published = japanDate(metadata.publishedAt);
  const header = [
    metadata.authorName,
    metadata.authorHandle ? `@${metadata.authorHandle}` : "",
    published ? `(${published})` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return [header, metadata.description, ...metadata.images, target.pasteUrl].join("\n");
}
