"""補助分類器にアニメ顔と手の参照ベクトルを追加するオフライン処理。"""
import argparse
import hashlib
import io
import zipfile
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper
from PIL import Image
from sklearn.preprocessing import normalize

from cc0_data import anime_samples

BASE = "fff58d52ddd252064dfc3dc62ae99d8bf69086b124b540bdc2309d3fec155256"
HANDS = "c2403444395842ad04c53612bad54b574443eae17a0723117a2ff87b9d72194f"
LAYERS = [("mean_1_unit", 220), ("detail_unit", 216)]


def centroids(session, samples):
    """正規化済みの最終層と中間層について、各群の平均方向を求める。"""
    batches = []
    for start in range(0, len(samples), 8):
        inputs = []
        for raw in samples[start:start + 8]:
            with Image.open(io.BytesIO(raw)) as image:
                rgb = image.convert("RGB").resize((224, 224), Image.Resampling.BILINEAR)
                inputs.append(np.asarray(rgb, np.float32).transpose(2, 0, 1))
        batches.append(session.run([name for name, _ in LAYERS], {"image": np.stack(inputs)}))
    return [normalize(np.vstack(batch).mean(0, keepdims=True))[0] for batch in zip(*batches)]


def build(args):
    faces = [face for _, face in anime_samples(args.dataset)]
    with args.hands.open("rb") as f:
        if (hashlib.file_digest(f, "sha256").hexdigest() != HANDS or
                hashlib.sha256(args.base.read_bytes()).hexdigest() != BASE):
            raise ValueError("モデルまたは参照画像の版が一致しません")
    with zipfile.ZipFile(args.hands) as archive:
        names = sorted(n for n in archive.namelist() if n.startswith("rps/") and n.endswith(".png"))
        hands = [archive.read(n) for n in names[::14]]

    model = onnx.load(args.base)
    graph = model.graph
    for name, size in LAYERS:
        graph.output.append(helper.make_tensor_value_info(name, TensorProto.FLOAT, ["batch_size", size]))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
    groups = [centroids(session, samples) for samples in (faces, hands)]
    del graph.output[2:]
    for (name, _), columns in zip(LAYERS, zip(*groups)):
        weights = name + "_references"
        graph.initializer.append(numpy_helper.from_array(np.column_stack(columns), weights))
        graph.node.append(helper.make_node("MatMul", [name, weights], [name + "_similarity"]))
    outputs = [name + "_similarity" for name, _ in LAYERS]
    graph.node.append(helper.make_node("Concat", outputs, ["references"], axis=1))
    graph.output.append(helper.make_tensor_value_info("references", TensorProto.FLOAT, ["batch_size", 4]))
    onnx.checker.check_model(model)
    onnx.save(model, args.output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("base", "dataset", "hands", "output"):
        parser.add_argument(key, type=Path)
    build(parser.parse_args())
