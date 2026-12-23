import type { BoardEncoding } from "../common/boardEncoding";

export type DecodedDatChunk = { text: string; utf8: boolean };
export type DecodeDatChunk = (bytes: Uint8Array, forceLegacy: boolean, firstChunk: boolean) => DecodedDatChunk;

/** 同じ応答の完全行を差分変換し、最終DATにも変換済み文字列を再利用する。 */
export class DatTextDecoder {
  private readonly chunks: Uint8Array[] = [];
  private receivedBytes = 0;
  private decodedBytes = 0;
  private nextChunkIndex = 0;
  private nextChunkOffset = 0;
  private text = "";
  private utf8 = true;

  private readonly decodeChunk: DecodeDatChunk;

  private readonly decodeWhole?: (bytes: Uint8Array) => { text: string; encoding: BoardEncoding };
  private wholeEncoding?: BoardEncoding;
  private needsWhole = false;
  private readonly detectJis: boolean;

  constructor(
    decodeChunk: DecodeDatChunk,
    decodeWhole?: (bytes: Uint8Array) => { text: string; encoding: BoardEncoding },
    detectJis = true,
  ) {
    this.detectJis = detectJis;
    this.decodeWhole = decodeWhole;
    this.decodeChunk = decodeChunk;
  }

  /** 直前に復号した本文の文字コードを返す。 */
  get detectedEncoding(): BoardEncoding {
    return this.wholeEncoding ?? (this.utf8 ? "UTF-8" : "Shift_JIS");
  }

  /** 受信バイト列への参照を保持する。入力の内容は変更しない。 */
  append(chunk: Uint8Array): void {
    if (
      this.decodeWhole &&
      !this.needsWhole &&
      ((!this.receivedBytes && chunk[0] === 0xef) || (this.detectJis && chunk.includes(0x1b)))
    )
      this.needsWhole = true;
    this.chunks.push(chunk);
    this.receivedBytes += chunk.byteLength;
  }

  /** 未変換部分だけを結合する。文字コード判定が変わった場合は先頭から取り出せる。 */
  private copyRange(start: number, end: number): Uint8Array {
    // 文字コードの再判定で先頭へ戻る場合だけ、既に通過したchunkも読み直す。
    let index = start < this.nextChunkOffset ? 0 : this.nextChunkIndex;
    let offset = start < this.nextChunkOffset ? 0 : this.nextChunkOffset;
    const first = this.chunks[index];
    if (first && end <= offset + first.length) {
      return first.subarray(start - offset, end - offset);
    }
    const bytes = new Uint8Array(end - start);
    while (offset < end) {
      const chunk = this.chunks[index];
      const from = Math.max(start, offset);
      const to = Math.min(end, offset + chunk.length);
      if (to > from) bytes.set(chunk.subarray(from - offset, to - offset), from - start);
      if (offset + chunk.length > end) break;
      offset += chunk.length;
      index++;
    }
    this.nextChunkIndex = index;
    this.nextChunkOffset = offset;
    return bytes;
  }

  /**
   * 完全行の末尾、または受信完了時の全文末尾まで変換する。
   * UTF-8不正を初めて検出した時だけ先頭を旧来文字コードで再変換し、全文判定と一致させる。
   * @param end 累積バイト位置。途中通知は必ずLF直後を指定する。
   * @param receivedBody 受信完了時に既に結合されている応答バイト列。指定時は結合済みの範囲を直接使う。
   */
  decodeTo(end: number, receivedBody?: Uint8Array): string {
    if (!Number.isSafeInteger(end) || end < this.decodedBytes || end > this.receivedBytes) {
      throw new RangeError("DATの変換範囲が受信済みバイト列の範囲外です");
    }
    if (end === this.decodedBytes) return this.text;
    const contiguous = receivedBody?.byteLength === end ? receivedBody : null;
    if (this.needsWhole && this.decodeWhole) {
      const decoded = this.decodeWhole(contiguous ?? this.copyRange(0, end));
      this.text = decoded.text;
      this.wholeEncoding = decoded.encoding;
      this.decodedBytes = end;
      return this.text;
    }
    const remaining = contiguous?.subarray(this.decodedBytes) ?? this.copyRange(this.decodedBytes, end);
    const next = this.decodeChunk(remaining, !this.utf8, this.decodedBytes === 0);
    if (this.utf8 && !next.utf8 && this.decodedBytes > 0) {
      this.text = this.decodeChunk(contiguous ?? this.copyRange(0, end), true, true).text;
    } else {
      this.text += next.text;
    }
    this.utf8 = next.utf8;
    this.decodedBytes = end;
    return this.text;
  }
}
