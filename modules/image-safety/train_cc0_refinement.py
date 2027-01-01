"""CC0 の原画だけから着衣と人体習作、赤い模様と染みの判別器を追加する。"""
import argparse
import io
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import helper, numpy_helper
from PIL import Image
from sklearn.linear_model import LogisticRegression

from add_blood_filter import variants
from cc0_data import anime_samples, clothing_samples, museum_files, verified

BASE = "4d6bdbc786267a3bc54f9ba299be1334b16e0adebe280564fa0a13877deec76a"


def sources(root):
    """人体習作は代理ラベル。評価用の原画やスコアは学習に使わない。"""
    for name, digest, group, _ in museum_files():
        yield verified(root / name, digest).read_bytes(), group == "study"
    for raw, _ in anime_samples(root):
        yield raw, False
    for raw in clothing_samples(root):
        yield raw, False


def training_examples(root):
    """全体・中央を両方の学習に使い、合成例は染みの学習だけに使う。"""
    rng = np.random.default_rng(4281)
    for raw, study in sources(root):
        with Image.open(io.BytesIO(raw)) as source:
            image = source.convert("RGB")
            full = np.asarray(image.resize((224, 224), Image.Resampling.BILINEAR), np.float32)
            yield full, study, False
            w, h = image.size
            crop = image.crop((w // 5, h // 5, w * 4 // 5, h * 4 // 5))
            yield np.asarray(crop.resize((224, 224), Image.Resampling.BILINEAR), np.float32), study, False
        if not study:
            pair = variants(full, rng, 1)
            next(pair)  # 原画は上で使用済み。
            for pixels, stain in pair:
                yield pixels, None, stain


def features(model, root):
    """端末と同じ正規化を施し、固定した既存モデルの436次元の特徴を得る。"""
    graph = model.graph
    graph.output.append(helper.make_tensor_value_info("art_input", onnx.TensorProto.FLOAT, [1, 436]))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
    del graph.output[-1]
    rows = []
    for pixels, study, stain in training_examples(root):
        rgb = np.asarray(pixels, np.float32) / 255
        norm = (rgb - np.float32([0.485, 0.456, 0.406])) / np.float32([0.229, 0.224, 0.225])
        x = session.run(["art_input"], {"normalized_image": norm.transpose(2, 0, 1)[None]})[0][0]
        rows.append((x, study, stain))
    return rows


def fit(rows):
    """クラスの件数差を補い、全体特徴と質感の重みを推論用の係数に統合する。"""
    weights, biases = [], []
    for task, texture in [(1, 3), (2, 8)]:
        x, y = zip(*[(row[0], row[task]) for row in rows if row[task] is not None])
        x = np.asarray(x, np.float64)
        mean = x.mean(axis=0)
        scale = np.repeat([1, texture], [220, 216])
        clf = LogisticRegression(C=10, class_weight="balanced", max_iter=600).fit((x - mean) * scale, y)
        weights.append(clf.coef_[0] * scale)
        biases.append(clf.intercept_[0] - mean @ weights[-1])
    return np.column_stack(weights).astype("f"), np.array(biases, "f")


def export(model, weights, biases, output):
    """既存の流血判別と同じ行列積に2列を追加し、端末側の出力順を固定する。"""
    graph = model.graph
    params = {item.name: item for item in graph.initializer}
    for name, extra in [("blood_weight", weights), ("blood_bias", biases)]:
        param = params[name]
        merged = np.concatenate([numpy_helper.to_array(param), extra], axis=-1)
        param.CopyFrom(numpy_helper.from_array(merged, name))
    evidence = next(out for out in graph.output if out.name == "evidence")
    evidence.type.tensor_type.shape.dim[1].dim_value = 9
    onnx.checker.check_model(model)
    onnx.save(model, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("base", "dataset", "output"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    base = onnx.load(verified(args.base, BASE))
    export(base, *fit(features(base, args.dataset)), args.output)
