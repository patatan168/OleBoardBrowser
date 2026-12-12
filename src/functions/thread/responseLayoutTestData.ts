/** 通常の表示条件と、大量の普通文章を使う高速スクロール条件を再現する。 */
import type { ThreadArchiveContent } from "../archive/threadArchiveTypes";
import type { NgRule } from "../ng/ngRules";
import type { InteractionSettings } from "../settings/interactionSettings";
import type { BoardResponseAlias, ResponseAliasKind } from "./responseAliasStorage";

type Pattern = Readonly<{ id: string; label: string }>;

/** 開発者設定で選べるヘッダーの表示条件。 */
export const RESPONSE_LAYOUT_TEST_HEADERS = [
  { id: "mixed", label: "全パターン" },
  { id: "normal", label: "通常" },
  { id: "empty", label: "名前・日時・IDなし" },
  { id: "long-name", label: "長い名前" },
  { id: "trip", label: "トリップ・キャップ" },
  { id: "donguri", label: "どんぐり" },
  { id: "long-donguri", label: "長いどんぐり" },
  { id: "hunter", label: "ハンター" },
  { id: "outage", label: "ころころ" },
  { id: "wacchoi", label: "ワッチョイ" },
  { id: "donguri-wacchoi", label: "どんぐり＋ワッチョイ" },
  { id: "secondary-id", label: "第2ID" },
  { id: "long-id", label: "長いID" },
  { id: "unicode", label: "絵文字・結合文字" },
  { id: "all-fields", label: "全項目・長文" },
  { id: "custom", label: "自由入力" },
] as const satisfies readonly Pattern[];

/** 開発者設定で選べる本文。メディアは明示的に有効にした場合だけ生成する。 */
export const RESPONSE_LAYOUT_TEST_BODIES = [
  { id: "mixed", label: "全パターン", media: false },
  { id: "short", label: "短文", media: false },
  { id: "ordinary", label: "通常の文章", media: false },
  { id: "scroll-stress", label: "文章・画像・AA・長文", media: true },
  { id: "wrapped", label: "日本語の折り返し", media: false },
  { id: "long", label: "長文・段階描画", media: false },
  { id: "unbroken", label: "改行なしの英数字", media: false },
  { id: "empty", label: "空の本文", media: false },
  { id: "blank-lines", label: "連続空行・空白", media: false },
  { id: "aa", label: "短いAA", media: false },
  { id: "wide-aa", label: "横長AA・最小幅", media: false },
  { id: "tall-aa", label: "縦長AA", media: false },
  { id: "mixed-aa", label: "AAと通常文", media: false },
  { id: "anchors", label: "安価・参照件数", media: false },
  { id: "conversation", label: "返信のまとまり", media: false },
  { id: "url", label: "長いURL", media: false },
  { id: "unicode", label: "絵文字・異体字・結合文字", media: false },
  { id: "image", label: "画像1枚", media: true },
  { id: "images", label: "画像複数枚", media: true },
  { id: "animated-image", label: "アニメーション画像", media: true },
  { id: "video", label: "動画リンク", media: true },
  { id: "custom", label: "自由入力", media: false },
] as const;

export type ResponseLayoutTestHeader = (typeof RESPONSE_LAYOUT_TEST_HEADERS)[number]["id"];
export type ResponseLayoutTestBody = (typeof RESPONSE_LAYOUT_TEST_BODIES)[number]["id"];

/** DATへ変換する前の自由入力ヘッダー。HTMLとしては解釈しない。 */
export type ResponseLayoutTestCustomHeader = {
  name: string;
  donguri: string;
  wacchoi: string;
  secondaryId: string;
  date: string;
  id: string;
};

/** 同じ入力から同じ検証レスを生成する条件。 */
export type ResponseLayoutTestOptions = {
  header: ResponseLayoutTestHeader;
  body: ResponseLayoutTestBody;
  repetitions: number;
  includeMedia: boolean;
  /** falseの場合は診断計測の追加負荷を外し、通常利用と同じ条件で検証する。 */
  layoutTrace?: boolean;
  alias: "none" | "short" | "long" | "custom";
  aliasKind: "all" | ResponseAliasKind;
  customAlias: string;
  ng: "none" | "hide" | "tap-to-reveal";
  ngChain: boolean;
  /** 更新ごとに安価件数を増やし、既読線付近の折り返しを確認する。 */
  refreshHeaderWrap?: boolean;
  /** 投稿フォームから一時DATへ追記し、投稿後の既読線を検証する。 */
  simulatePost?: boolean;
  displaySettings?: InteractionSettings;
  customHeader: ResponseLayoutTestCustomHeader;
  customBody: string;
};

/** 全組み合わせを1巡する、通信なしの初期条件。 */
export const DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS: ResponseLayoutTestOptions = {
  header: "mixed",
  body: "mixed",
  repetitions: 1,
  includeMedia: false,
  alias: "none",
  aliasKind: "all",
  customAlias: "検証用の名付け",
  ng: "none",
  ngChain: false,
  customHeader: {
    name: "検証用の名無しさん",
    donguri: "警備員[Lv.0][新芽]",
    wacchoi: "ﾜｯﾁｮｲ ab12-Test",
    secondaryId: "abc0001",
    date: "2026/09/05(土) 12:34:56.78",
    id: "DEMO0000",
  },
  customBody: "表示を確認する本文を入力してください。",
};

// 既存キャラクターを転載せず、罫線と幾何学模様だけで組み立てた検証用AA。
const AA = "  ┌────┐\n  │ ／＼ │\n  │ ＼／ │\n  ├─┬──┤\n  └─┴──┘";
const MAX_CUSTOM_FIELD_LENGTH = 4_000;
const MAX_CUSTOM_BODY_LENGTH = 20_000;
const MAX_RESPONSES = 2_000;
export const ORDINARY_SCROLL_TEST_RESPONSE_COUNT = 4_000;

/**
 * 普通の長さと改行の異なる4000レスを、同じ条件で繰り返し生成する。
 * @param options 現在の検証設定。文字設定は引き継ぎ、名付け・NG・媒体を外す。
 * @returns 通常ヘッダーと通信不要の本文だけを使う一時検証条件。
 */
export function createOrdinaryScrollTestOptions(
  options: ResponseLayoutTestOptions = DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS,
): ResponseLayoutTestOptions {
  return {
    ...options,
    header: "normal",
    body: "ordinary",
    repetitions: ORDINARY_SCROLL_TEST_RESPONSE_COUNT,
    includeMedia: false,
    alias: "none",
    ng: "none",
    ngChain: false,
    refreshHeaderWrap: false,
    simulatePost: false,
  };
}

/** 画像・AA・長文を含む4000レスを、診断ログの追加負荷なしで検証する。 */
export function createHeavyScrollTestOptions(options: ResponseLayoutTestOptions): ResponseLayoutTestOptions {
  return { ...createOrdinaryScrollTestOptions(options), body: "scroll-stress", includeMedia: true, layoutTrace: false };
}

const ORDINARY_SCROLL_PARAGRAPHS = [
  "昨日は帰り道で少し遠回りして、公園のそばを歩いてきました。夕方は涼しくて歩きやすかったです。家に戻ってから夕食を作り、積んでいた本を少し読みました。特別なことはなかったけれど、ゆっくり過ごせた一日でした。",
  "週末の予定を考えているのですが、天気がよければ近くの川沿いまで散歩に行こうと思っています。\n途中にあるパン屋で昼食を買って、ベンチで休むくらいの気軽な予定です。雨になったら部屋の片付けをして、しばらく使っていなかった道具の整理をするつもりです。",
  "最近、朝の時間を少しだけ早めてみました。起きてすぐに慌てて出かけるよりも、飲み物を用意して一息つく時間がある方が落ち着きます。まだ毎日は続いていませんが、無理に長い時間を作らず、できる日だけ試しています。\n夜に翌日の持ち物をそろえておくと、朝の準備もかなり楽になります。以前は忘れ物に気づいて戻ることがあったので、この習慣は続けたいです。",
  "今日作ったスープは、冷蔵庫に残っていた野菜をまとめて使ったものです。玉ねぎを先に炒めてから水を加え、にんじんとじゃがいもを順に入れました。味付けは塩とこしょうだけにして、食べる直前に少し調整しました。\n多めにできたので、明日の昼にも食べられそうです。材料をきちんと量らずに作った割には、思っていたよりよい味になりました。次は豆を入れてみようかと考えています。",
  "机の上に物が増えてきたので、使う頻度に合わせて置き場所を決め直しました。よく使うものは手の届くところに置き、それ以外は引き出しへ移しました。\n最初は全部を一度に片付けようと思ったのですが、それだと途中で疲れてしまいます。今日は机の右半分だけと決めたら、短い時間でも進めやすかったです。\n片付けた場所が空いているだけで、作業を始めるときの気分が少し変わります。残りも同じように小さく分けて進める予定です。細かい紙類は、必要なものを確認してから整理します。",
  "久しぶりに友人と話して、最近読んだ本や作った料理のことを聞きました。住んでいる場所は離れていますが、何でもない話をする時間はやはり楽しいです。\nこちらからは、散歩の途中で見つけた店や、家で試している小さな習慣のことを話しました。すぐに役に立つ話ばかりではなくても、後から思い出して試してみたいことがいくつかありました。\n次に会う日程はまだ決まっていません。お互いの予定が合う時期に、無理のない範囲で集まれたらよいと思っています。行きたい場所の候補だけ先に出して、詳しいことは近くなってから決めることにしました。",
] as const;
/** 実在しない検証専用URL。画像・動画の取得時は自作の端末内素材へ置き換える。 */
export const RESPONSE_LAYOUT_TEST_MEDIA_ROOT = "https://response-layout-test.invalid/media";
/** 名付けルールを実際の板から分離する検証専用の板識別子。 */
export const RESPONSE_LAYOUT_TEST_BOARD_URL = "https://response-layout-test.invalid/test";

/** 自由入力をDATの区切りやHTMLとして解釈させず、文字として表示する。 */
function escapeDatText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** 指定パターンの生ヘッダーを、実際のDAT解析経路へ渡せる形で組み立てる。 */
function createHeader(pattern: ResponseLayoutTestHeader, custom: ResponseLayoutTestCustomHeader) {
  const header: ResponseLayoutTestCustomHeader = {
    name: "検証用の名無しさん",
    donguri: "",
    wacchoi: "",
    secondaryId: "",
    date: "2026/09/05(土) 12:34:56.78",
    id: "DEMO0000",
  };
  switch (pattern) {
    case "empty":
      header.name = "";
      header.date = "";
      header.id = "";
      break;
    case "long-name":
      header.name = "とても長い表示名の折り返し確認".repeat(6);
      break;
    case "trip":
      header.name = "検証用 ◆TripTest01 ★";
      break;
    case "donguri":
      header.donguri = "警備員[Lv.0][新芽]";
      break;
    case "long-donguri":
      header.donguri = "警備員[Lv.288][UR武][UR防][木][苗][芽]";
      break;
    case "hunter":
      header.donguri = "ハンター[Lv.999][木]";
      break;
    case "outage":
      header.donguri = "ころころ";
      break;
    case "wacchoi":
      header.wacchoi = "ﾜｯﾁｮｲ ab12-Test";
      break;
    case "donguri-wacchoi":
      header.donguri = "警備員[Lv.0][新芽]";
      header.wacchoi = "ｱﾒ MM00-Demo";
      break;
    case "secondary-id":
      header.wacchoi = "ﾜｯﾁｮｲ-p test-0000";
      header.secondaryId = "abc0001";
      break;
    case "long-id":
      header.id = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      break;
    case "unicode":
      header.name = "😀👩‍💻か\u3099葛\u{E0100}表示名".repeat(4);
      break;
    case "all-fields":
      header.name = "長い名前と全ヘッダー項目".repeat(5);
      header.donguri = "警備員[Lv.288][UR武][UR防][木]";
      header.wacchoi = "ﾜｯﾁｮｲ-p abcdefgh-01234567";
      header.secondaryId = "abc0001";
      header.id = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      break;
    case "custom":
      Object.assign(header, custom);
      break;
  }
  const field = (value: string) => escapeDatText(value.slice(0, MAX_CUSTOM_FIELD_LENGTH).replace(/[\r\n]+/gu, " "));
  const name =
    field(header.name) +
    (header.donguri ? `</b> ${field(header.donguri)}<b>` : "") +
    (header.wacchoi ? ` </b>(${field(header.wacchoi)})<b>` : "") +
    (header.secondaryId ? ` </b>(${field(header.secondaryId)})<b>` : "");
  return { name, date: field(header.date) + (header.id ? ` ID:${field(header.id)}` : "") };
}

/** 親・兄弟・孫と、独立した別の話題を持つ端末確認用の返信関係。 */
const CONVERSATION_TEST_CASES = [
  { targets: [], text: "本題の相談です。" },
  { targets: [1], text: "本題への最初の返信です。" },
  { targets: [2], text: "最初の返信への補足です。" },
  { targets: [1], text: "本題への二つ目の返信です。" },
  { targets: [2], text: "最初の返信への別の意見です。" },
  { targets: [1], text: "本題への三つ目の返信です。" },
  { targets: [4], text: "二つ目の返信への補足です。" },
  { targets: [], text: "ここからは別の話題です。" },
  { targets: [8], text: "別の話題への返信です。" },
] as const;

/** 同じ返信先への兄弟・孫と、独立した別の話題を9レスごとに再現する。 */
function createConversationTestBody(index: number): string {
  const pattern = CONVERSATION_TEST_CASES[index % CONVERSATION_TEST_CASES.length] ?? CONVERSATION_TEST_CASES[0];
  const base = Math.floor(index / CONVERSATION_TEST_CASES.length) * CONVERSATION_TEST_CASES.length;
  const references = pattern.targets.map((target) => `>>${base + target}`).join(" ");
  return `${references ? `${references}\n` : ""}${index + 1}番: ${pattern.text}`;
}

/** サイズ・改行・フォント・安価・メディアの異なる本文を作る。 */
function createBody(pattern: ResponseLayoutTestBody, customBody: string, index = 0): string {
  switch (pattern) {
    case "conversation":
      return createConversationTestBody(index);
    case "scroll-stress": {
      const prefix = `${index + 1}回目の記録です。\n`;
      const variant = Math.floor(index / 8) % 64;
      switch (index % 8) {
        case 2:
          return prefix + createBody("wide-aa", customBody, index);
        case 3:
          return prefix + createBody("tall-aa", customBody, index);
        case 4:
          return prefix + createBody("long", customBody, index);
        case 5:
        case 6:
          return (
            prefix +
            ["wide.png", "tall.png", "square.png"]
              .map((name) => `${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/stress-${variant}-${name}`)
              .join("\n")
          );
        case 7:
          return `${prefix}${createBody("animated-image", customBody, index)}\n${createBody("video", customBody, index)}`;
        default:
          return createBody("ordinary", customBody, index);
      }
    }
    case "ordinary":
      return `${index + 1}回目の記録です。\n${ORDINARY_SCROLL_PARAGRAPHS[index % ORDINARY_SCROLL_PARAGRAPHS.length]}`;
    case "empty":
      return "";
    case "wrapped":
      return "日本語の折り返し位置と句読点、行間を確認します。".repeat(12);
    case "long":
      return Array.from({ length: 80 }, (_, i) => `${i + 1}行目：長い本文の段階描画と再表示を確認します。`).join("\n");
    case "unbroken":
      return "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".repeat(30);
    case "blank-lines":
      return "空行の前\n\n\n\n\n     半角空白\n　　　　全角空白\n\t\tタブ\n\n空行の後";
    case "aa":
      return AA;
    case "wide-aa":
      return ["  ┌────┐  ", "  │ ／＼ │  ", "  │ ＼／ │  ", "  └────┘  "].map((line) => line.repeat(12)).join("\n");
    case "tall-aa":
      return Array(6).fill(AA).join("\n");
    case "mixed-aa":
      return `AAの前の通常文です。\n${AA}\n\n${AA}\nAAの後にも日本語と絵文字😀が入ります。`;
    case "anchors":
      return ">>1\n>>1,2,3\n>>2-5\n参照先ポップアップと、同じID・名前の出現回数を確認します。";
    case "url":
      return `長いURLの折り返し\nhttps://example.com/${"long-path/".repeat(24)}?query=test&value=123`;
    case "unicode":
      return "😀🚀👨‍👩‍👧‍👦🇯🇵❤️か\u3099葛\u{E0100}\n".repeat(16);
    case "image":
      return `${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/wide.png`;
    case "images":
      return `${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/wide.png\n${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/tall.png\n${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/square.png`;
    case "animated-image":
      return `${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/moving.gif`;
    case "video":
      return `${RESPONSE_LAYOUT_TEST_MEDIA_ROOT}/moving.mp4`;
    case "custom":
      return customBody.slice(0, MAX_CUSTOM_BODY_LENGTH).replace(/\r\n?/gu, "\n");
    default:
      return "短い本文です。";
  }
}

/** 選択条件に合うケースだけを取り出し、全組み合わせの件数を求める。 */
function resolveCases(options: ResponseLayoutTestOptions) {
  const headers = RESPONSE_LAYOUT_TEST_HEADERS.filter((pattern) =>
    options.header === "mixed" ? pattern.id !== "mixed" && pattern.id !== "custom" : pattern.id === options.header,
  );
  const bodies = RESPONSE_LAYOUT_TEST_BODIES.filter(
    (pattern) =>
      (options.body === "mixed"
        ? !["mixed", "custom", "ordinary", "scroll-stress", "conversation"].includes(pattern.id)
        : pattern.id === options.body) &&
      (options.includeMedia || !pattern.media),
  );
  const ordinary = options.body === "ordinary" || options.body === "scroll-stress";
  const repetitions = Number.isFinite(options.repetitions)
    ? Math.min(ordinary ? ORDINARY_SCROLL_TEST_RESPONSE_COUNT : 100, Math.max(1, Math.floor(options.repetitions)))
    : 1;
  return {
    headers,
    bodies,
    count: Math.min(
      ordinary ? ORDINARY_SCROLL_TEST_RESPONSE_COUNT : MAX_RESPONSES,
      headers.length * bodies.length * repetitions,
    ),
  };
}

/** 現在の選択で生成するレス数を返す。スクロール条件は最大4000レス、他の条件は最大2000レス。 */
export function getResponseLayoutTestCount(options: ResponseLayoutTestOptions) {
  return resolveCases(options).count;
}

/** 保存済み設定を書き換えず、本物の名付け解決処理へ渡す一時ルールを作る。 */
export function createResponseLayoutTestAliases(options: ResponseLayoutTestOptions): BoardResponseAlias[] {
  if (options.alias === "none") return [];
  const kinds: ResponseAliasKind[] =
    options.aliasKind === "all" ? ["id", "secondaryId", "wacchoi"] : [options.aliasKind];
  return kinds.map((kind) => ({
    id: `layout-test-alias-${kind}`,
    boardUrl: RESPONSE_LAYOUT_TEST_BOARD_URL,
    kind,
    pattern: ".+",
    patternKind: "regex",
    name:
      options.alias === "custom"
        ? options.customAlias.trim().slice(0, 40) || "検証用の名付け"
        : options.alias === "long"
          ? "長い名付けとヘッダーの折り返しを確認するための検証用の名前です".slice(0, 40)
          : kind === "wacchoi"
            ? "名付けﾜｯﾁｮｲ"
            : kind === "secondaryId"
              ? "名付け第2ID"
              : "名付けID",
    enabled: true,
    createdAt: 0,
  }));
}

/** 5レスごとの架空IDを対象に、実際の非表示・タップ解除・連鎖NGを試す一時ルールを作る。 */
export function createResponseLayoutTestNgRules(options: ResponseLayoutTestOptions): NgRule[] {
  if (options.ng === "none") return [];
  return [
    {
      id: "layout-test-ng",
      field: "id",
      pattern: "LAYOUTNG",
      patternKind: "text",
      scope: "board",
      boardUrl: RESPONSE_LAYOUT_TEST_BOARD_URL.replace(/\/$/u, ""),
      displayMode: options.ng,
      chain: options.ngChain,
      enabled: true,
      createdAt: 0,
    },
  ];
}

/**
 * 実際のDATパーサーとスレッド画面へ渡す、一時的な検証データを生成する。
 * 全組み合わせはヘッダーと本文を交互に変え、同じIDへの参照件数も増やす。
 * @param options ヘッダー・本文と繰り返し条件。
 * @param runId 毎回異なる識別子。前回の実測キャッシュを引き継がず初回表示を検証する。
 * @returns 永続アーカイブへ保存しないオフラインスレッド。
 */
export function createResponseLayoutTestContent(
  options: ResponseLayoutTestOptions,
  runId: string,
): ThreadArchiveContent {
  const { headers, bodies, count } = resolveCases(options);
  if (count === 0) throw new Error("表示するパターンを選択してください");
  const title = options.simulatePost
    ? "投稿後・既読線検証"
    : options.refreshHeaderWrap
      ? "ヘッダー更新・既読線検証"
      : `レス表示検証：${headers.length > 1 ? "全ヘッダー" : headers[0]?.label} × ${bodies.length > 1 ? "全本文" : bodies[0]?.label}`;
  const rows = Array.from({ length: count }, (_, index) => {
    const headerIndex = index % headers.length;
    const header = createHeader(headers[headerIndex]?.id ?? "normal", options.customHeader);
    const bodyIndex = (Math.floor(index / headers.length) + headerIndex) % bodies.length;
    if (options.ng !== "none" && index % 5 === 0) {
      header.date = `${header.date.replace(/ ID:.*$/u, "")} ID:LAYOUTNG`;
    }
    const ngReference = options.ng !== "none" && index % 5 === 1 ? `>>${index}\nNG対象レスへの返信です。\n` : "";
    const body = escapeDatText(
      ngReference + createBody(bodies[bodyIndex]?.id ?? "short", options.customBody, index),
    ).replaceAll("\n", "<br>");
    return `${header.name}<>sage<>${header.date}<>${body}<>${index === 0 ? escapeDatText(title) : ""}\n`;
  });
  const datText = options.refreshHeaderWrap || options.simulatePost ? createHeaderWrapRefreshDat(0) : rows.join("");
  return {
    datText,
    entry: {
      id: `layout-test-${runId}`,
      title,
      originalFileName: "response-layout-test.dat",
      responseCount: options.refreshHeaderWrap || options.simulatePost ? HEADER_WRAP_INITIAL_COUNT : count,
      byteLength: new TextEncoder().encode(datText).byteLength,
      importedAt: 0,
      encoding: "UTF-8",
    },
  };
}

const HEADER_WRAP_INITIAL_COUNT = 24;

/** 既存レスの本文を変えず、追記レスからの安価でヘッダー件数と折り返しを増やす。 */
export function createHeaderWrapRefreshDat(revision: number): string {
  const generation = Math.max(0, Math.min(20, Math.floor(revision)));
  const initial = Array.from(
    { length: HEADER_WRAP_INITIAL_COUNT },
    (_, index) =>
      `${"名".repeat(2 + (index % 12))}<>sage<>2026/09/16(水) 12:00:00 ID:CHECK${index}<>折り返し検証 ${index + 1}<br>ここまで読んだの位置を確認します。<>${index === 0 ? "ヘッダー更新・既読線検証" : ""}\n`,
  );
  const additions = Array.from(
    { length: generation },
    (_, index) =>
      `追加${index + 1}<>sage<>2026/09/16(水) 12:01:00 ID:ADD${index}<>${Array.from({ length: HEADER_WRAP_INITIAL_COUNT }, (_, target) => `&gt;&gt;${target + 1}`).join(" ")}<br>更新 ${index + 1}<>\n`,
  );
  return initial.join("") + additions.join("");
}
