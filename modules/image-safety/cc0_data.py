"""CC0 の固定版と画像の照合。学習用の画像本体はリポジトリに含めない。"""
import csv
import hashlib
import io
import re
import subprocess
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

import pyarrow.parquet as pq
from PIL import Image

ROOT = Path(__file__).resolve().parent
SHARD = "train-00000-of-00042.parquet"
SHARD_SHA = "56192603057e9d1d990c93bb4686fad0e171ffbed6e55bcb73aa03240ea2f869"
CLOTHING_SHARD = "train-00001-of-00042.parquet"
CLOTHING_SHA = "a1dea4b5dfad1e3690c5ea294fb7f69b6b4ce81d9438a9e6dea36a3a481072f0"
REVISION = "13c9c9a1df5cf927962b575e51b110c4fa113d5c"


def records(name):
    with (ROOT / name).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def verified(path, digest):
    """配布元でファイルが差し替わった場合は別の版を混ぜず停止する。"""
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise ValueError(f"画像データの SHA-256 が一致しません: {path}")
    return path


def anime_samples(root):
    """固定した行順で全体画像と顔領域を返す。検出器は再生成時に不要。"""
    rows = records("anime_faces.csv")
    coords = {int(r["row"]): tuple(int(r[k]) for k in ("left", "top", "right", "bottom")) for r in rows}
    if len(coords) != 128 or len(rows) != len(coords):
        raise ValueError("顔の参照画像は重複のない128件が必要です")
    shard = pq.ParquetFile(verified(root / SHARD, SHARD_SHA))
    images = {}
    index = 0
    for batch in shard.iter_batches(batch_size=8, columns=["image"]):
        for item in batch.column(0):
            if index in coords:
                images[index] = item.as_py()["bytes"]
            index += 1
    if len(images) != len(coords):
        raise ValueError("顔の参照画像に範囲外の行があります")
    for row, box in coords.items():
        raw = images[row]
        with Image.open(io.BytesIO(raw)) as image:
            left, top, right, bottom = box
            if not (0 <= left < right <= image.width and 0 <= top < bottom <= image.height):
                raise ValueError(f"顔の切り出し範囲が不正です: {row}")
            buf = io.BytesIO()
            image.convert("RGB").crop(box).save(buf, format="PNG")
        yield raw, buf.getvalue()


def clothing_samples(root, name=CLOTHING_SHARD, digest=CLOTHING_SHA, expected=319):
    """別の分割ファイルから、着衣を示すキャプションのある対照例を選ぶ。"""
    exclude = re.compile(
        r"nud|naked|bikini|swim|lingerie|panties|underwear|shirtless|bare chest|breast|cleavage|"
        r"seductive|bra\b|suggestive|revealing|provocative|erotic|sexy|intimate|blood|wound|gore|bathing|exposed"
    )
    clothing = re.compile(r"dress|shirt|coat|blouse|uniform|kimono|jacket|sweater|hoodie|outfit")
    shard = pq.ParquetFile(verified(root / name, digest))
    count = 0
    for batch in shard.iter_batches(batch_size=8, columns=["image", "phi3_caption"]):
        for row in batch.to_pylist():
            text = (row["phi3_caption"] or "").lower()
            if clothing.search(text) and not exclude.search(text):
                count += 1
                yield row["image"]["bytes"]
    if count != expected:
        raise ValueError("着衣イラストの抽出件数が一致しません")


def museum_files(filename="museum_art.csv"):
    """館の CC0 作品に限定した収蔵番号から配布先を組み立てる。"""
    rows = records(filename)
    expected = {"study": 48, "portrait": 32} if filename == "museum_art.csv" else {"study": 26, "control": 260}
    if (Counter(r["group"] for r in rows) != expected
            or len({r["sha256"] for r in rows}) != len(rows)
            or len({r["accession"] for r in rows}) != len(rows)):
        raise ValueError("作品の件数または重複を確認してください")
    for row in rows:
        code = row["accession"]
        if not re.fullmatch(r"[0-9]{4}\.[0-9]+(?:\.[a-z])?", code) or row["group"] not in expected:
            raise ValueError(f"作品の指定が不正です: {row}")
        name = f"{code}_web.jpg"
        yield name, row["sha256"], row["group"], f"https://openaccess-cdn.clevelandart.org/{code}/{name}"


ADDITIONAL_SHARDS = [
    ("train-00002-of-00042.parquet", "535cff16d503f8be29fb6d2e565188bd5729c49d367101e0a6ce6e4ef090e53d", 324),
    ("train-00003-of-00042.parquet", "c861d5460dd1a2cb248dbed3dfc1c877940c046cd46f1c748b69b456a6668ea3", 328),
]


def download(root):
    """必要な原本のみを取得し、検証に成功したファイルを保存する。"""
    root.mkdir(parents=True, exist_ok=True)
    source_root = f"https://huggingface.co/datasets/alfredplpl/anime-with-caption-cc0/resolve/{REVISION}/data/"
    files = [(name, digest, source) for name, digest, _, source in museum_files()]
    files.extend((name, digest, source) for name, digest, _, source in museum_files("additional_art.csv"))
    for name, digest, _ in [(SHARD, SHARD_SHA, 128), (CLOTHING_SHARD, CLOTHING_SHA, 319), *ADDITIONAL_SHARDS]:
        files.append((name, digest, source_root + name))
    for name, digest, source in files:
        target = root / name
        if target.exists():
            verified(target, digest)
            continue
        with TemporaryDirectory(dir=root) as folder:
            temp = Path(folder) / name
            subprocess.run(["curl", "--fail", "--silent", "--show-error", "--location",
                            "--proto", "=https", "--retry", "2", "--output", str(temp), source], check=True)
            verified(temp, digest).replace(target)


if __name__ == "__main__":
    download(Path("cc0"))
