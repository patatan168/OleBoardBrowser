"""第三者の音源・旋律を使わず、板の新着通知用の短い電子音を合成する。"""
from pathlib import Path
import math
import struct
import wave

SAMPLE_RATE = 44_100
DURATION = 0.82


def synthesize_sample(time: float) -> float:
    """短い下降チャープと、丸い上昇チャープを余韻つきで重ねる。"""
    value = 0.0
    for start, duration, frequency, sweep, gain in [
        (0.025, 0.16, 930, -380, 0.25),
        (0.245, 0.42, 620, 220, 0.29),
    ]:
        local = time - start
        if not 0 <= local < duration:
            continue
        ratio = local / duration
        envelope = min(1, local / 0.008) * (1 - ratio) ** 2
        phase = 2 * math.pi * (frequency * local + sweep * local * local / (2 * duration))
        # 高調波を弱く加えた丸い電子音。立ち上がり・末尾はフェードしてクリックを防ぐ。
        value += gain * envelope * (math.sin(phase) + 0.16 * math.sin(3 * phase))
    return value


def main() -> None:
    """再現可能な16bitモノラルPCM WAVをassetsへ書き出す。"""
    output = Path(__file__).resolve().parents[1] / "assets/sounds/board-new-thread.wav"
    samples = [synthesize_sample(index / SAMPLE_RATE) for index in range(round(DURATION * SAMPLE_RATE))]
    with wave.open(str(output), "wb") as target:
        target.setnchannels(1)
        target.setsampwidth(2)
        target.setframerate(SAMPLE_RATE)
        target.writeframes(b"".join(struct.pack("<h", round(sample * 32767)) for sample in samples))


if __name__ == "__main__":
    main()
