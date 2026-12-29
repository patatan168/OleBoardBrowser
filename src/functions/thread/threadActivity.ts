import type { typeParseDat } from "@/functions/dat/parseDat";

const TARGET_RESPONSES_PER_BIN = 8;
const MAX_ACTIVITY_BINS = 48;
const MINUTE_IN_MILLISECONDS = 60_000;
const MIN_ACTIVITY_RATE_RATIO_FOR_STRETCH = 1.1;
const STABLE_ACTIVITY_MAX_INTENSITY = 0.14;
const MIN_VISIBLE_ACTIVE_INTENSITY = 0.04;
const ACTIVITY_CONTRAST_EXPONENT = 3.5;
const RESPONSE_DATE_PATTERN = /(\d{4})\/(\d{1,2})\/(\d{1,2}).*?(\d{1,2}):(\d{2}):(\d{2})/;

/** スクロールバーへ描画する、レス位置ごとの投稿速度。 */
export type ThreadActivityBin = {
  startResponseNumber: number;
  intensity: number;
  postsPerMinute: number;
};

/** 不変のレス配列が生存している間だけ、勢いグラフの集計結果を保持するキャッシュ。 */
export type ThreadActivityBinsCache = WeakMap<readonly typeParseDat[], ThreadActivityBin[]>;

/**
 * 検索前と同じレス配列へ戻った場合は、日時解析済みの勢いグラフを再利用する。
 * @param cache 画面内で共有するキャッシュ。参照されなくなったレス配列は保持しない。
 * @param items 不変のレス配列。レス追加・日時変更・並べ替えは新しい配列で渡す。
 * @returns 集計済みの勢い区間。呼び出し側では変更しない。
 */
export function getOrCreateThreadActivityBins(cache: ThreadActivityBinsCache, items: readonly typeParseDat[]) {
  const cached = cache.get(items);
  if (cached) return cached;
  const bins = createThreadActivityBins(items);
  cache.set(items, bins);
  return bins;
}

type PostingHour = { prefix: string; start: number; hour: number; uniform?: boolean };

/** 同じ時間帯の2件目で初めて、夏時間などによる時刻の飛びがないことを確かめる。 */
function isUniformPostingHour(cache: PostingHour) {
  const first = new Date(cache.start);
  const last = new Date(cache.start + 3_599_000);
  return (
    first.getHours() === cache.hour &&
    first.getMinutes() === 0 &&
    last.getHours() === cache.hour &&
    last.getMinutes() === 59 &&
    first.getTimezoneOffset() === last.getTimezoneOffset()
  );
}

/** 時差変更のない同一時間帯では、分秒だけを読み直してローカル時刻を返す。 */
function parseSameHourTimestamp(date: string, hourCache: PostingHour) {
  const start = hourCache.prefix.length;
  if (start && date.startsWith(hourCache.prefix) && date[start + 2] === ":") {
    hourCache.uniform ??= isUniformPostingHour(hourCache);
    const m1 = date.charCodeAt(start) - 48;
    const m2 = date.charCodeAt(start + 1) - 48;
    const s1 = date.charCodeAt(start + 3) - 48;
    const s2 = date.charCodeAt(start + 4) - 48;
    if (hourCache.uniform && m1 >= 0 && m1 < 6 && m2 >= 0 && m2 < 10 && s1 >= 0 && s1 < 6 && s2 >= 0 && s2 < 10) {
      return hourCache.start + ((m1 * 10 + m2) * 60 + s1 * 10 + s2) * 1000;
    }
  }
  return undefined;
}

/** 日付とローカル時刻を検証し、同じ時間帯の次の投稿に使う基準時刻を更新する。 */
function parseFullTimestamp(date: string, hourCache: PostingHour) {
  const match = date.match(RESPONSE_DATE_PATTERN);
  if (!match) return null;
  const yearNumber = Number(match[1]);
  const monthNumber = Number(match[2]);
  const dayNumber = Number(match[3]);
  const hourNumber = Number(match[4]);
  const minuteNumber = Number(match[5]);
  const secondNumber = Number(match[6]);
  const dateValue = new Date(yearNumber, monthNumber - 1, dayNumber, hourNumber, minuteNumber, secondNumber);
  if (
    dateValue.getFullYear() !== yearNumber ||
    dateValue.getMonth() !== monthNumber - 1 ||
    dateValue.getDate() !== dayNumber ||
    dateValue.getHours() !== hourNumber ||
    dateValue.getMinutes() !== minuteNumber ||
    dateValue.getSeconds() !== secondNumber
  ) {
    return null;
  }
  const timestamp = dateValue.getTime();
  const prefix = date.slice(0, (match.index ?? 0) + match[0].length - 5);
  if (prefix !== hourCache.prefix) {
    hourCache.prefix = prefix;
    hourCache.start = timestamp - (minuteNumber * 60 + secondNumber) * 1000;
    hourCache.hour = hourNumber;
    hourCache.uniform = undefined;
  }
  return timestamp;
}

/** レス番号方向の各区間について、1分あたり投稿数を計算する。 */
function calculatePostsPerMinute(items: readonly typeParseDat[], binCount: number) {
  // 同一秒の連投は区間をまたいで再利用し、全レス分の日時を保持しない。
  const hourCache: PostingHour = { prefix: "", start: 0, hour: 0 };
  const parsedDates = new Map<string, number | null>();
  let previousDate: string | undefined;
  let previousTimestamp = 0;
  const rates: number[] = [];
  for (let binIndex = 0; binIndex < binCount; binIndex++) {
    const startIndex = Math.floor((binIndex * items.length) / binCount);
    const endIndex = Math.max(startIndex + 1, Math.floor(((binIndex + 1) * items.length) / binCount));
    let count = 0;
    let earliest = Infinity;
    let latest = -Infinity;
    for (let index = startIndex; index < endIndex; index += 1) {
      const date = items[index].date;
      let timestamp = date === previousDate ? previousTimestamp : parsedDates.get(date);
      if (timestamp === undefined) {
        timestamp = parseSameHourTimestamp(date, hourCache);
        if (timestamp === undefined) {
          // ツリー表示で時間帯を行き来しても、完全な日時解析は一度だけにする。
          timestamp = parseFullTimestamp(date, hourCache);
          parsedDates.set(date, timestamp);
          previousDate = undefined;
        } else {
          previousTimestamp = timestamp;
          previousDate = date;
        }
      }
      if (timestamp === null) continue;
      count += 1;
      earliest = Math.min(earliest, timestamp);
      latest = Math.max(latest, timestamp);
    }
    const duration = latest - earliest;
    rates.push(count < 2 ? 0 : duration <= 0 ? count : ((count - 1) * MINUTE_IN_MILLISECONDS) / duration);
  }
  return rates;
}

/**
 * 投稿速度を対数化し、最大区間を維持しながら中〜低域を圧縮してピークとの差を明確にする。
 * 約10%以下の差は平常域へ抑え、それ以上の差では相対最大を1として2番手以下を下寄りにする。
 * @param rates 各区間の1分あたり投稿数。
 * @returns 0〜1へ正規化した、グラフの横位置と配色に使う強度。
 */
export function normalizeThreadActivityRates(rates: readonly number[]) {
  const intensities: number[] = [];
  let maximum = 0;
  let minimumPositive = Infinity;
  let positiveCount = 0;
  for (const rate of rates) {
    const value = Math.log1p(Math.max(0, rate));
    intensities.push(value);
    maximum = Math.max(maximum, value);
    if (value > 0) {
      minimumPositive = Math.min(minimumPositive, value);
      positiveCount++;
    }
  }
  if (maximum <= 0) return intensities;

  const range = maximum - minimumPositive;
  const stable = positiveCount >= 2 && Math.exp(range) < MIN_ACTIVITY_RATE_RATIO_FOR_STRETCH;
  for (let i = 0; i < intensities.length; i++) {
    const value = intensities[i];
    if (value <= 0) continue;
    if (positiveCount < 2 || stable) {
      intensities[i] = (value / maximum) * (stable ? STABLE_ACTIVITY_MAX_INTENSITY : 1);
    } else {
      const emphasized = ((value - minimumPositive) / range) ** ACTIVITY_CONTRAST_EXPONENT;
      intensities[i] = MIN_VISIBLE_ACTIVE_INTENSITY + emphasized * (1 - MIN_VISIBLE_ACTIVE_INTENSITY);
    }
  }
  return intensities;
}

/**
 * レス位置と対応する投稿速度を、スクロールバー用の0〜1の強度へ正規化する。
 *
 * @param items 投稿順のレス一覧。
 * @returns 上から下へ並べる勢い区間。日時が不足する場合も0強度の区間を返す。
 */
export function createThreadActivityBins(items: readonly typeParseDat[]): ThreadActivityBin[] {
  if (items.length === 0) return [];
  const binCount = Math.min(MAX_ACTIVITY_BINS, Math.max(1, Math.ceil(items.length / TARGET_RESPONSES_PER_BIN)));
  const postsPerMinute = calculatePostsPerMinute(items, binCount);
  const intensities = normalizeThreadActivityRates(postsPerMinute);
  return postsPerMinute.map((rate, binIndex) => ({
    startResponseNumber: items[Math.floor((binIndex * items.length) / binCount)]?.index ?? binIndex,
    postsPerMinute: rate,
    intensity: intensities[binIndex] ?? 0,
  }));
}
