import { JIS0208_ROWS } from "./jis0208.ts";

let encodedPairs: Map<string, number> | undefined;

/** 使用時に一度だけ、JIS X 0208の区点から逆引き表を作る。 */
function getEncodedPairs() {
  if (encodedPairs) return encodedPairs;
  encodedPairs = new Map();
  for (const [row, characters] of JIS0208_ROWS.entries()) {
    for (let col = 0; col < characters.length; col++) {
      if (characters[col] !== "�") encodedPairs.set(characters[col], ((row + 0x21) << 8) | (col + 0x21));
    }
  }
  return encodedPairs;
}

type JisMode = "ascii" | "roman" | "kana" | "kanji";
const designation = { ascii: [0x1b, 0x28, 0x42], roman: [0x1b, 0x28, 0x4a], kanji: [0x1b, 0x24, 0x42] };

/** ISO-2022-JPの指示列を解釈し、JIS X 0208の区点をUnicodeに復号する。 */
export function decodeIso2022Jp(bytes: Uint8Array): string {
  let mode: JisMode = "ascii";
  let output = "";
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (byte === 0x1b) {
      const group = bytes[i + 1],
        code = bytes[i + 2];
      if (group === 0x24 && (code === 0x40 || code === 0x42)) mode = "kanji";
      else if (group === 0x28 && code === 0x42) mode = "ascii";
      else if (group === 0x28 && code === 0x4a) mode = "roman";
      else if (group === 0x28 && code === 0x49) mode = "kana";
      else {
        output += "�";
        continue;
      }
      i += 2;
    } else if (byte > 0x7f || byte === 0x0e || byte === 0x0f) {
      output += "�";
    } else if (mode === "kanji") {
      const trail = bytes[i + 1];
      if (byte >= 0x21 && byte <= 0x7e && trail >= 0x21 && trail <= 0x7e) {
        output += JIS0208_ROWS[byte - 0x21]?.[trail - 0x21] ?? "�";
        i++;
      } else output += "�";
    } else if (mode === "kana") {
      output += byte >= 0x21 && byte <= 0x5f ? String.fromCharCode(0xff61 + byte - 0x21) : "�";
    } else if (mode === "roman" && (byte === 0x5c || byte === 0x7e)) {
      output += byte === 0x5c ? "¥" : "‾";
    } else output += String.fromCharCode(byte);
  }
  return output;
}

/** ASCII・JISローマ字・JIS X 0208を切り替え、往復できない文字は数値参照で出力する。 */
export function encodeIso2022Jp(value: string): Uint8Array {
  let output = new Uint8Array(Math.max(32, value.length));
  let length = 0;
  /** 長いDATでも各バイトを個別の数値オブジェクトとして保持しない。 */
  function write(byte: number) {
    if (length === output.length) {
      const next = new Uint8Array(length * 2);
      next.set(output);
      output = next;
    }
    output[length++] = byte;
  }
  let mode: keyof typeof designation = "ascii";
  /** 直前の集合と異なる場合だけエスケープ列を出す。 */
  function switchMode(next: keyof typeof designation) {
    if (mode === next) return;
    for (const byte of designation[next]) write(byte);
    mode = next;
  }
  const pairs = getEncodedPairs();
  for (const ch of value) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 128 && cp !== 0x1b && cp !== 0x0e && cp !== 0x0f) {
      switchMode("ascii");
      write(cp);
      continue;
    }
    if (ch === "¥" || ch === "‾") {
      switchMode("roman");
      write(ch === "¥" ? 0x5c : 0x7e);
      continue;
    }
    const pair = pairs.get(ch);
    if (pair) {
      switchMode("kanji");
      write(pair >> 8);
      write(pair & 0xff);
    } else {
      switchMode("ascii");
      for (const digit of `&#${cp};`) write(digit.charCodeAt(0));
    }
  }
  switchMode("ascii");
  return output.subarray(0, length);
}
