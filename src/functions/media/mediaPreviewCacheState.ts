/** 確認済みキー、確定済み修復、未確定候補、進行中要求を独立して管理する。 */
export type MediaCacheRepairTicket = Readonly<{ baseKey: string; generation: number; sequence: number }>;
type Options = { now?: () => number; knownLimit?: number; confirmedTtlMs?: number; repairLimit?: number };

/** 先頭の古いキーから、指定件数に収まるまで破棄する。 */
function trimMap<Key, Value>(map: Map<Key, Value>, maximum: number) {
  while (map.size > maximum) {
    const first = map.keys().next();
    if (first.done) break;
    map.delete(first.value);
  }
}

/** ストレージやネイティブAPIを含まない、プレビューキャッシュの状態を作る。 */
export function createMediaPreviewCacheState({
  now = Date.now,
  knownLimit = 4096,
  confirmedTtlMs = 5 * 60 * 1000,
  repairLimit = 512,
}: Options = {}) {
  const known = new Map<string, number>();
  const committed = new Map<string, string>();
  const pending = new Map<string, { key: string; ticket: MediaCacheRepairTicket }>();
  const latest = new Map<string, MediaCacheRepairTicket>();
  let generation = 0;
  let sequence = 0;

  /** 表示候補を優先し、候補がなければ確定済みキーか元のキーを返す。 */
  const getEffectiveKey = (baseKey: string) => pending.get(baseKey)?.key ?? committed.get(baseKey) ?? baseKey;
  /** ネイティブで確認したキーをTTL付きのLRUへ記録する。 */
  const rememberKnown = (key: string) => {
    known.delete(key);
    known.set(key, now());
    trimMap(known, knownLimit);
  };
  /** 現世代で、同じ画像に対して最後に開始した要求か判定する。 */
  const isRepairCurrent = (ticket: MediaCacheRepairTicket) =>
    ticket.generation === generation && latest.get(ticket.baseKey) === ticket;
  /** 終了済み要求を解放する。後から始めた要求は取り消さない。 */
  const finishRepair = (ticket: MediaCacheRepairTicket) => {
    if (latest.get(ticket.baseKey) === ticket) latest.delete(ticket.baseKey);
  };

  return {
    generation: () => generation,
    getEffectiveKey,
    rememberKnown,
    isRepairCurrent,
    finishRepair,
    /** 有効期限切れの確認を破棄し、有効ならLRUの末尾へ移す。 */
    isKnown(key: string) {
      const confirmedAt = known.get(key);
      if (confirmedAt === undefined) return false;
      if (now() - confirmedAt >= confirmedTtlMs) {
        known.delete(key);
        return false;
      }
      known.delete(key);
      known.set(key, confirmedAt);
      return true;
    },
    /** 読み込んだ対応表から、不正値を捨てて確定済みの修復だけを復元する。 */
    restoreMappings(value: unknown) {
      if (!Array.isArray(value)) return;
      for (const entry of value) {
        if (!Array.isArray(entry) || entry.length !== 2) continue;
        const [baseKey, key] = entry;
        if (typeof baseKey !== "string" || !baseKey || typeof key !== "string" || !key) continue;
        committed.delete(baseKey);
        committed.set(baseKey, key);
        trimMap(committed, repairLimit);
      }
    },
    /** 未確定候補を含めず、保存可能な修復対応表を返す。 */
    serializeMappings: () => JSON.stringify([...committed]),
    /** 同じ画像の前の要求を無効化し、新しい要求を識別する。 */
    beginRepair(baseKey: string): MediaCacheRepairTicket {
      const ticket = Object.freeze({ baseKey, generation, sequence: ++sequence });
      latest.set(baseKey, ticket);
      return ticket;
    },
    /** 最新要求の結果だけを表示候補へ採用する。永続化はまだ行わない。 */
    stageRepair(ticket: MediaCacheRepairTicket, key: string) {
      if (!isRepairCurrent(ticket)) return false;
      known.delete(getEffectiveKey(ticket.baseKey));
      known.delete(ticket.baseKey);
      pending.set(ticket.baseKey, { key, ticket });
      return true;
    },
    /** 表示成功を記録し、候補があれば確定済み対応表へ移す。 */
    confirmImage(baseKey: string) {
      rememberKnown(getEffectiveKey(baseKey));
      const candidate = pending.get(baseKey);
      if (!candidate) return false;
      pending.delete(baseKey);
      committed.delete(baseKey);
      committed.set(baseKey, candidate.key);
      trimMap(committed, repairLimit);
      finishRepair(candidate.ticket);
      return true;
    },
    /** 表示に失敗した候補だけを捨て、確定済みキーをそのまま利用する。 */
    rejectImage(baseKey: string) {
      const candidate = pending.get(baseKey);
      if (!candidate) return;
      known.delete(candidate.key);
      pending.delete(baseKey);
      finishRepair(candidate.ticket);
    },
    /** 世代を進め、進行中要求とすべてのキャッシュ状態を無効化する。 */
    clear() {
      generation += 1;
      known.clear();
      committed.clear();
      pending.clear();
      latest.clear();
    },
  };
}
