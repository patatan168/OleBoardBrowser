"""自作の図形だけから検証用PNG・GIF・無音MP4を生成する（外部素材不使用）。"""

import argparse
import base64
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib


def png(width, height):
    """縦横比と四辺の欠けを確認できる単純な図形をPNGにする。"""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    pixels = bytearray()
    for y in range(height):
        pixels.append(0)
        for x in range(width):
            border = x < 8 or y < 8 or x >= width - 8 or y >= height - 8
            center = width // 3 <= x < width * 2 // 3 and height // 3 <= y < height * 2 // 3
            color = (235, 170, 55) if border else (220, 80, 120) if center else (45, 120, 170)
            pixels.extend(color)
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(pixels, 9)) + chunk(b"IEND", b""))


def main():
    """素材を一時生成し、端末内へ展開するためのTypeScriptデータを出力する。"""
    parser = argparse.ArgumentParser()
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory:
        folder = Path(directory)
        for name, width, height in [("wide", 480, 160), ("tall", 160, 480), ("square", 240, 240)]:
            (folder / f"{name}.png").write_bytes(png(width, height))
        common = [args.ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
                  "color=c=0x2d78aa:s=240x160:r=12:d=2", "-vf",
                  "drawbox=x=80:y=50:w=80:h=60:color=0xdc5078:t=fill,fade=t=in:d=1", "-an"]
        subprocess.run(common + ["-loop", "0", str(folder / "moving.gif")], check=True)
        subprocess.run(common + ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                                 str(folder / "moving.mp4")], check=True)
        media = []
        for path in sorted(folder.iterdir()):
            data = path.read_bytes()
            mime = {".png": "image/png", ".gif": "image/gif", ".mp4": "video/mp4"}[path.suffix]
            media.append({"name": path.name, "mime": mime, "byteLength": len(data),
                          "base64": base64.b64encode(data).decode("ascii")})
    target = Path(__file__).resolve().parent.parent / "src/functions/thread/responseLayoutTestMediaAssets.ts"
    target.write_text("/** 自作図形のみ。scripts/generate-response-layout-test-media.pyで生成。 */\n"
                      + "export const RESPONSE_LAYOUT_TEST_MEDIA_ASSETS = "
                      + json.dumps(media, ensure_ascii=False, indent=2) + " as const;\n")


if __name__ == "__main__":
    main()
