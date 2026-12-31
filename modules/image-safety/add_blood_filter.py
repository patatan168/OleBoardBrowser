"""CC0 の肖像画・アニメ絵と合成した飛沫・染みから流血表現の補助判別器を作る。"""
import argparse
import io
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import helper, numpy_helper
from PIL import Image
from sklearn.linear_model import LogisticRegression

from cc0_data import anime_samples, museum_files, verified

BASE = "08ce2d66cac3f395041a81c1687c27b219af5a0995dcbcc91758956dc77f2a69"


def field(rng, width, height):
    """空間スケールを変えた濃淡を生成する。"""
    noise = rng.standard_normal((height, width), dtype=np.float32)
    return np.asarray(Image.fromarray(noise).resize((224, 224), Image.Resampling.BILINEAR))


def variants(image, rng, pairs):
    """同じ原画と色から、飛沫・垂れ跡と、単なる赤い面を対にして作る。"""
    yield image, False
    for i in range(pairs):
        base = np.clip(image * rng.uniform(0.5, 1.2), 0, 255)
        fine = field(rng, 112, 112)
        shade = field(rng, 12, 12)
        red = np.array([rng.uniform(78, 150), rng.uniform(3, 24), rng.uniform(3, 24)])
        pigment = np.clip(red + shade[..., None] * 19 + base * 0.08, 0, 255)
        region = field(rng, 4, 4)
        for stain in (False, True):
            shape = region
            if stain:
                shape = region + field(rng, 54, 8 if i % 2 else 54) * 0.8 + fine * 0.42
            alpha = np.clip((shape - rng.uniform(0.3, 1.3)) * 4, 0, 1)[..., None]
            yield base * (1 - alpha) + pigment * alpha, stain


def samples(root, rng):
    """評価用と分離した肖像画32枚とアニメ絵128枚から学習例を作る。"""
    for name, digest, group, _ in museum_files():
        if group == "portrait":
            with Image.open(verified(root / name, digest)) as source:
                image = source.convert("RGB").resize((224, 224), Image.Resampling.BILINEAR)
            yield from variants(np.asarray(image, np.float32), rng, 6)
    for raw, _ in anime_samples(root):
        with Image.open(io.BytesIO(raw)) as source:
            image = source.convert("RGB").resize((224, 224), Image.Resampling.BILINEAR)
        yield from variants(np.asarray(image, np.float32), rng, 2)


def train(model, root):
    """固定した既存の特徴だけで線形分類器を学習し、端末用の係数に戻す。"""
    graph = model.graph
    graph.output.append(helper.make_tensor_value_info("art_input", onnx.TensorProto.FLOAT, [1, 436]))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
    del graph.output[-1]
    rng = np.random.default_rng(481)
    features, labels = [], []
    for pixels, label in samples(root, rng):
        rgb = np.asarray(pixels, np.float32) / 255
        normalized = (rgb - np.float32([0.485, 0.456, 0.406])) / np.float32([0.229, 0.224, 0.225])
        tensor = normalized.transpose(2, 0, 1)[None]
        features.append(session.run(["art_input"], {"normalized_image": tensor})[0][0])
        labels.append(label)
    x = np.asarray(features, dtype=np.float64)
    mean = x.mean(axis=0)
    scale = np.repeat([1, 8], [220, 216])
    clf = LogisticRegression(C=10, max_iter=600).fit((x - mean) * scale, labels)
    weight = clf.coef_.T * scale[:, None]
    return weight.astype("f"), (clf.intercept_ - mean @ weight).astype("f")


def export(model, weight, bias, output):
    """創傷スコア6個の末尾に流血の判別値を加える。"""
    graph = model.graph
    graph.initializer.extend([numpy_helper.from_array(weight, "blood_weight"),
                              numpy_helper.from_array(bias, "blood_bias")])
    evidence = next(node for node in graph.node if "evidence" in node.output)
    evidence.input.append("blood_logit")
    graph.node.insert(list(graph.node).index(evidence),
                      helper.make_node("Gemm", ["art_input", "blood_weight", "blood_bias"], ["blood_logit"]))
    next(out for out in graph.output if out.name == "evidence").type.tensor_type.shape.dim[1].dim_value = 7
    onnx.checker.check_model(model)
    onnx.save(model, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field_name in ("base", "dataset", "output"):
        parser.add_argument(field_name, type=Path)
    args = parser.parse_args()
    base = onnx.load(verified(args.base, BASE))
    export(base, *train(base, args.dataset), args.output)
