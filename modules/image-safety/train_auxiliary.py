"""固定したXSモデルの特徴から創傷・正常対照の補助分類器を学習する。端末では実行しない。"""
import argparse
import csv
import hashlib
import io
import random
import zipfile
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper
from PIL import Image
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import normalize

BASE = "8c28c49d9075f3ad15ebdc2961f02d5b3f99be944815b848b49c9f0e6f3fb689"
DATA = "00370cab8eebe941fb25c7d7fc0e8fd34fc513cb96a04e695d0b6b2c8610bd2c"


def pool_features(graph):
    """XSの途中3層を空間平均し、最終層とは独立に評価する。"""
    layers = ["add_305", "add_581", "add_965"]
    for name in layers:
        graph.node.append(helper.make_node("ReduceMean", [name, "val_485"], [name + "_avg"], keepdims=0))
    graph.node.append(helper.make_node("Concat", [n + "_avg" for n in layers], ["detail"], axis=1))


def fit(features, labels, weights):
    """方向を正規化して、線形判別の係数と両群の平均方向を求める。"""
    z = normalize(features)
    clf = LogisticRegression(C=10, max_iter=500).fit(z, labels, sample_weight=weights)
    means = normalize(np.stack([z[labels].mean(0), z[~labels].mean(0)]))
    return np.column_stack((clf.coef_.T, means.T)).astype("float32"), np.array([clf.intercept_[0], 0, 0], "float32")


def export(base, features, labels, weights, output):
    model = onnx.load(base)
    graph = model.graph
    pool_features(graph)
    for name, data in zip(["mean_1", "detail"], features):
        coef, bias = fit(data, labels, weights)
        graph.initializer.extend([numpy_helper.from_array(coef, name + "_weights"),
                                  numpy_helper.from_array(bias, name + "_bias")])
        graph.node.append(helper.make_node("LpNormalization", [name], [name + "_unit"], axis=1, p=2))
        graph.node.append(helper.make_node("Gemm", [name + "_unit", name + "_weights", name + "_bias"],
                                           [name + "_evidence"]))
    graph.node.append(helper.make_node("Concat", ["mean_1_evidence", "detail_evidence"], ["evidence"], axis=1))
    graph.output.append(helper.make_tensor_value_info("evidence", TensorProto.FLOAT, ["batch_size", 6]))
    onnx.checker.check_model(model)
    onnx.save(model, output)


def samples(archive, clinical):
    with (clinical / "metadata.csv").open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    random.Random(42).shuffle(rows)
    for folder, positive in [("wound_main", True), ("Nomal", False)]:
        paths = sorted(n for n in archive.namelist() if n.startswith(folder + "/") and n.lower().endswith(".jpg"))
        random.Random(231).shuffle(paths)
        for n in paths[:1000]:
            yield archive.read(n), positive, 1
        selected = [r["img_path"] for r in rows if (
            (r["severity"] == "Severe" and r["type"] in ("Pressure", "Venous")) if positive else r["type"] == "Normal")]
        for n in sorted(selected[:160]):
            yield (clinical / "images" / Path(n).name).read_bytes(), positive, 1 if positive else 4


def train(args):
    for path, sha in [(args.base, BASE), (args.dataset, DATA)]:
        if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
            raise ValueError(f"入力ファイルが想定した版と異なります {path}")
    model = onnx.load(args.base)
    pool_features(model.graph)
    for name, size in [("mean_1", 220), ("detail", 216)]:
        model.graph.output.append(helper.make_tensor_value_info(name, TensorProto.FLOAT, ["batch_size", size]))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
    batches, labels, weights, images = [], [], [], []
    with zipfile.ZipFile(args.dataset) as archive:
        for raw, label, weight in samples(archive, args.clinical):
            with Image.open(io.BytesIO(raw)) as image:
                rgb = image.convert("RGB").resize((224, 224), Image.Resampling.BILINEAR)
                images.append(np.asarray(rgb, np.float32).transpose(2, 0, 1))
            labels.append(label)
            weights.append(weight)
            if len(images) == 8:
                batches.append(session.run(["mean_1", "detail"], {"image": np.stack(images)}))
                images.clear()
    if len(labels) != 2212 or sum(labels) != 1160:
        raise ValueError("学習データの件数が一致しません")
    if images:
        batches.append(session.run(["mean_1", "detail"], {"image": np.stack(images)}))
    features = [np.vstack(group) for group in zip(*batches)]
    export(args.base, features, np.array(labels), np.array(weights), args.output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("base", "dataset", "clinical", "output"):
        parser.add_argument(field, type=Path)
    train(parser.parse_args())
