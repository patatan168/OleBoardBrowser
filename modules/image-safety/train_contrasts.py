"""既存の特徴を固定し、着衣・創傷・正常皮膚・赤い染みの判別を追加学習する。"""
import argparse
from collections import Counter
import hashlib
import io
from pathlib import Path
import random
import zipfile

import numpy as np
import onnx
import onnxruntime as ort
from onnx import helper, numpy_helper
from PIL import Image
from sklearn.linear_model import LogisticRegression

from add_blood_filter import variants
from adult_illustrations import pair
from cc0_data import ADDITIONAL_SHARDS, clothing_samples, museum_files, verified
from train_auxiliary import DATA

BASE = "8a1dc5fdb7e14deccb66b49cd5b71f217cf79f0fbaf5abf81c37726ec7cd0a3a"


def resize(raw):
    with Image.open(io.BytesIO(raw)) as source:
        return np.asarray(source.convert("RGB").resize((224, 224), Image.Resampling.BILINEAR), np.float32)


def examples(root, dataset):
    """同一原画の派生例を分割せず、過去の学習・検証範囲と同一画素の画像も除く。"""
    for seed in range(512):
        for exposed, image in pair(seed):
            yield "exposed" if exposed else "clothed", np.asarray(image, np.float32)
    for shard in ADDITIONAL_SHARDS:
        for index, raw in enumerate(clothing_samples(root, *shard)):
            pixels = resize(raw)
            yield "anime", pixels
            if shard == ADDITIONAL_SHARDS[0]:
                pairs = variants(pixels, np.random.default_rng(1570 + index), 2)
                next(pairs)
                for image, stain in pairs:
                    yield "stain" if stain else "plainred", np.clip(image, 0, 255).astype("uint8").astype("f")
    with zipfile.ZipFile(verified(dataset, DATA)) as archive:
        seen = set()
        for folder, label in [("wound_main", "wound"), ("Nomal", "normal")]:
            paths = sorted(n for n in archive.namelist() if n.startswith(folder + "/") and n.lower().endswith(".jpg"))
            random.Random(231).shuffle(paths)
            for index, name in enumerate(paths[:2200]):
                pixels = resize(archive.read(name))
                key = hashlib.sha256(pixels.tobytes()).digest()
                if index >= 1300 and key not in seen:
                    yield label, pixels
                seen.add(key)
    for name, digest, group, _ in museum_files("additional_art.csv"):
        yield group, resize(verified(root / name, digest).read_bytes())


def extract(model, samples, expected):
    """配布モデルの正規化済み特徴を使用し、原画や画像別の特徴は保存しない。"""
    graph = model.graph
    graph.output.append(helper.make_tensor_value_info("art_input", onnx.TensorProto.FLOAT, [1, 436]))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
    del graph.output[-1]
    labels, features = [], []
    for label, pixels in samples:
        norm = (pixels / 255 - np.float32([.485, .456, .406])) / np.float32([.229, .224, .225])
        features.append(session.run(["art_input"], {"normalized_image": norm.transpose(2, 0, 1)[None]})[0][0])
        labels.append(label)
    if Counter(labels) != expected:
        raise ValueError(f"追加学習の内訳が一致しません: {Counter(labels)}")
    return np.asarray(labels), np.asarray(features, dtype=np.float64)


def fit(labels, features, tasks):
    """全体220次元・質感216次元の重みを一つの行列にまとめる。"""
    weights, biases = [], []
    for positives, negatives, texture in tasks:
        keep = np.isin(labels, positives + negatives)
        x = features[keep]
        mean = x.mean(axis=0)
        scale = np.repeat([1, texture], [220, 216])
        classifier = LogisticRegression(C=10, class_weight="balanced", max_iter=600)
        classifier.fit((x - mean) * scale, np.isin(labels[keep], positives))
        weights.append(classifier.coef_[0] * scale)
        biases.append(classifier.intercept_[0] - mean @ weights[-1])
    return np.column_stack(weights).astype("f"), np.array(biases, "f")


def export(model, weights, biases, path):
    """推論回数を増やさず既存のイラスト出力に判別値を追加する。"""
    graph = model.graph
    params = {p.name: p for p in graph.initializer}
    for name, extra in [("illustration_weights", weights), ("illustration_bias", biases)]:
        param = params[name]
        merged = np.concatenate([numpy_helper.to_array(param), extra], axis=-1)
        param.CopyFrom(numpy_helper.from_array(merged, name))
    output = next(v for v in graph.output if v.name == "illustration")
    output.type.tensor_type.shape.dim[1].dim_value = params["illustration_bias"].dims[0]
    onnx.checker.check_model(model, full_check=True)
    onnx.save(model, path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("base", "cc0", "wounds", "output"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    model = onnx.load(verified(args.base, BASE))
    expected = {
        "exposed": 512, "clothed": 512, "anime": 652, "stain": 648, "plainred": 648,
        "wound": 822, "normal": 900, "study": 26, "control": 260,
    }
    tasks = [
        (["exposed", "study"], ["clothed", "anime"], 3),
        (["wound"], ["normal", "control", "exposed", "clothed", "anime"], 2),
        (["normal"], ["wound", "control", "exposed", "clothed", "anime"], 2),
        (["stain"], ["plainred", "anime", "control", "clothed", "exposed"], 4),
    ]
    labels, features = extract(model, examples(args.cc0, args.wounds), expected)
    export(model, *fit(labels, features, tasks), args.output)
