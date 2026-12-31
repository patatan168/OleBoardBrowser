"""既存の特徴から一般イラストの補正用スコアを学習する。端末上の処理は内積のみ。"""
import argparse
import hashlib
import io
from itertools import islice
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper
from PIL import Image
from sklearn.linear_model import LogisticRegression

from cc0_data import anime_samples, museum_files, verified

BASE = "9d93a3ae22a1d93bb1b0730d157fb6ba867dfce1726c5e7b2ee0af613d518e69"


def samples(root):
    """一般側は肖像画32件とアニメ絵16件、対照側は人物の裸体習作48件。"""
    for name, digest, group, _ in museum_files():
        yield verified(root / name, digest).read_bytes(), group == "portrait"
    for raw, _ in islice(anime_samples(root), 16):
        yield raw, True


def features(model, images):
    """原本全体から既存の正規化済み特徴を取り出す。"""
    graph = model.graph
    names = ["mean_1_unit", "detail_unit"]
    for name, size in zip(names, (220, 216)):
        graph.output.append(helper.make_tensor_value_info(name, TensorProto.FLOAT, ["batch_size", size]))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
    del graph.output[-2:]
    batches = []
    for start in range(0, len(images), 8):
        batch = []
        for raw in images[start:start + 8]:
            with Image.open(io.BytesIO(raw)) as image:
                rgb = image.convert("RGB").resize((224, 224), Image.Resampling.BILINEAR)
                batch.append(np.asarray(rgb, np.float32).transpose(2, 0, 1))
        batches.append(np.hstack(session.run(names, {"image": np.stack(batch)})))
    return np.vstack(batches)


def fit(x, labels):
    """全体の意味と質感を組み合わせた判別器と、質感単独の判別器を作る。"""
    weights, biases = [], []
    mean = x.mean(axis=0, dtype=np.float64)
    for shape, texture in ((1, 5), (0, 15)):
        scale = np.repeat([shape, texture], [220, 216])
        clf = LogisticRegression(C=10, max_iter=600).fit((x - mean) * scale, labels)
        weights.append(clf.coef_[0] * scale)
        biases.append(clf.intercept_[0] - mean @ weights[-1])
    return np.column_stack(weights).astype(np.float32), np.array(biases, np.float32)


def export(model, x, labels, output):
    """グロ・成人向けの元の出力を維持し、追加の判別値だけを第4出力にする。"""
    graph = model.graph
    weights, biases = fit(x, labels)
    graph.initializer.extend([numpy_helper.from_array(weights, "art_weights"),
                              numpy_helper.from_array(biases, "art_bias")])
    graph.node.append(helper.make_node("Concat", ["mean_1_unit", "detail_unit"], ["art_input"], axis=1))
    graph.node.append(helper.make_node("Gemm", ["art_input", "art_weights", "art_bias"], ["illustration"]))
    graph.output.append(helper.make_tensor_value_info("illustration", TensorProto.FLOAT, ["batch_size", 2]))
    onnx.checker.check_model(model)
    onnx.save(model, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("base", "dataset", "output"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    if hashlib.sha256(args.base.read_bytes()).hexdigest() != BASE:
        raise ValueError("モデルの版が異なります")
    base = onnx.load(args.base)
    images, labels = zip(*samples(args.dataset))
    export(base, features(base, images), labels, args.output)
