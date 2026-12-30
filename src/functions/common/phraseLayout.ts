/** 表示用の区切りだけを作る。検索・コピー・保存には元の文字列を使う。 */
import { estimateResponseTextUnits } from "./responseTextMetrics.ts";

const JOINER = "\u2060";
const SHORT_TAIL = 2;
let segmenter: Intl.Segmenter | null | undefined;

/** 機能が使える環境で、日本語の分割が必要になった時点で一度だけ辞書を準備する。 */
function getSegmenter() {
  if (segmenter === undefined) {
    segmenter =
      typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter("ja", { granularity: "word" })
        : null;
  }
  return segmenter;
}

const PARTICLE = /^(?:から|まで|より|だけ|でも|には|では|へも|にも|[はがをにへでとのもやかねよ])/u;
const TOKEN = /[一-龯々〆ヶ]+|[ァ-ヺー]+|[ぁ-ゖー]+|[a-zA-Z0-9_]+|\s+|./gu;
const SUFFIX =
  /^(.{2,})(一覧|設定|更新|履歴|表示|検索|操作|管理|解除|登録|追加|削除|保存|確認|方法|機能|ニュース|スレッド|スクロール)$/u;

/** 文字種の境界とよく使う複合語を分け、助詞・閉じ括弧は直前へ寄せる。 */
export function splitDisplayPhrases(text: string, dictionary: Intl.Segmenter | null = getSegmenter()) {
  const phrases: string[] = [];
  // 単語分割のない端末では文字種と送り仮名から境界を推定する。
  const tokens =
    dictionary && /[ぁ-ヺー一-龯]/u.test(text)
      ? Array.from(dictionary.segment(text), (part) => part.segment)
      : (text.match(TOKEN) ?? []);
  for (const token of tokens) {
    const previous = phrases.length - 1;
    if (previous >= 0 && !/\s$/u.test(phrases[previous])) {
      const particle = token.match(PARTICLE)?.[0];
      if (particle && (!dictionary || token === particle)) {
        phrases[previous] += particle;
        if (particle.length < token.length) phrases.push(token.slice(particle.length));
        continue;
      }
      if (
        (!dictionary && /^[ぁ-ゖ]{1,3}$/u.test(token) && /[一-龯]$/u.test(phrases[previous])) ||
        /^[、。！？）」』】・,.!?：:]/u.test(token) ||
        /[（「『【]$/u.test(phrases[previous])
      ) {
        phrases[previous] += token;
        continue;
      }
    }
    const compound = token.match(SUFFIX);
    if (compound) phrases.push(compound[1], compound[2]);
    else phrases.push(token);
  }
  return phrases;
}

/** 日本語の語中での自動改行を抑える。長い連続文字列は端末の折り返しに任せる。 */
export function formatPhraseTitle(text: string) {
  if (!/[ぁ-ヺー一-龯]/u.test(text)) return text;
  return splitDisplayPhrases(text)
    .map((part) =>
      part.length > 1 && part.length <= 10
        ? part.replace(/([ぁ-ヺー一-龯a-zA-Z0-9])(?=[ぁ-ヺー一-龯])/gu, `$1${JOINER}`)
        : part,
    )
    .join("");
}

/** 検索で語の途中に強調範囲があっても、元のタイトルの改行位置を維持する。 */
export function createPhraseSlice(text: string) {
  const display = formatPhraseTitle(text);
  if (text === display) return (part: string) => part;
  const offsets = [0];
  let cursor = 0;
  for (let i = 0; i < text.length; i++) {
    if (display[cursor] === JOINER && text[i] !== JOINER) cursor++;
    offsets.push(++cursor);
  }
  return (part: string, start: number) => display.slice(offsets[start], offsets[start + part.length]);
}

/** 表示専用の不可視文字を数えずに2行目の長さを判定する。 */
export function hasShortTail(text: string) {
  let length = 0;
  for (const char of text.trim()) if (char !== JOINER && ++length > SHORT_TAIL) return false;
  return length > 0;
}

/** UTF-16のサロゲートペアを分断せず、末尾2文字の開始位置までだけ逆走する。 */
export function titlePrefixEnd(text: string) {
  let end = text.trimEnd().length;
  let remaining = SHORT_TAIL;
  while (end > 0 && remaining > 0) {
    const code = text.charCodeAt(--end);
    if (code === 0x2060) continue;
    if (code >= 0xdc00 && code <= 0xdfff && end > 0) {
      const lead = text.charCodeAt(end - 1);
      if (lead >= 0xd800 && lead <= 0xdbff) end--;
    }
    remaining--;
  }
  return end;
}

// 幅変更のたびに同じラベルを辞書で引き直さない。ユーザーのタイトルは保持しない。
const buttonPhrases = new Map<string, readonly string[]>();
function getButtonPhrases(text: string) {
  const cached = buttonPhrases.get(text);
  if (cached) return cached;
  const phrases = splitDisplayPhrases(text);
  if (text.length <= 32) {
    if (buttonPhrases.size >= 32) buttonPhrases.clear();
    buttonPhrases.set(text, phrases);
  }
  return phrases;
}

/** 1行に収まる場合は原寸を保ち、短い末尾だけなら縮小して残りを1行目に入れる。 */
export function layoutPhraseLabel(
  text: string,
  width: number,
  fontSize: number,
  mode: "title" | "thread" | "button" = "title",
) {
  const button = mode === "button";
  const original = { text, fontSize };
  if (width <= 0 || !text || /[\r\n]/u.test(text)) return original;
  if (text.length * fontSize <= width && !text.includes("\t")) return original;
  const units = estimateResponseTextUnits(text) / 100;
  if (units * fontSize <= width || (!button && units > width / fontSize + SHORT_TAIL + 1)) return original;
  // スレッド名は単語分割をせず、短い末尾の縮小だけ判定する。
  if (mode === "thread") {
    const end = titlePrefixEnd(text);
    if (estimateResponseTextUnits(text.slice(0, end).trimEnd()) * fontSize > width * 100) return original;
    return { text, fontSize: Math.max(fontSize * 0.8, Math.floor(width / units)) };
  }
  const phrases = button ? getButtonPhrases(text) : splitDisplayPhrases(text);
  let used = 0;
  let cut = 0;
  for (const part of phrases) {
    used += estimateResponseTextUnits(part) / 100;
    if (used * fontSize > width) break;
    cut += part.length;
  }
  const tail = text.slice(cut).trimStart();
  // 小数の文字サイズが端末側で切り上げられて末尾が欠けるのを避ける。
  const fit = (length: number) => Math.max(1, Math.min(fontSize, Math.floor(width / length)));
  if (hasShortTail(tail) || (button && phrases.length === 1)) {
    const size = fit(units);
    if (!button || phrases.length === 1 || size >= fontSize * 0.6) {
      return { text, fontSize: Math.max(fontSize * (button ? 0.6 : 0.8), size) };
    }
  }
  if (!button || phrases.length < 2) return original;
  // 先頭語すら入らない狭いボタンでは、2行のうち長い方が最短になる区切りを選ぶ。
  let best = Infinity;
  let bestCut = 0;
  let prefix = 0;
  let firstUnits = 0;
  for (let i = 0; i < phrases.length - 1; i++) {
    const phrase = phrases[i];
    prefix += phrase.length;
    firstUnits += estimateResponseTextUnits(phrase) / 100;
    const longest = Math.max(firstUnits, units - firstUnits);
    if (longest < best) {
      best = longest;
      bestCut = prefix;
    }
  }
  const first = text.slice(0, bestCut).trimEnd();
  const second = text.slice(bestCut).trimStart();
  if (!first || !second) return original;
  if (hasShortTail(second) && fit(units) >= fontSize * 0.6) return { text, fontSize: fit(units) };
  return { text: `${first}\n${second}`, fontSize: Math.max(fontSize * 0.6, fit(best)) };
}
