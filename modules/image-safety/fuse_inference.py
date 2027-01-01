"""学習後の固定グラフで注意機構の加重和と同じ入力を使う分類器を統合する。"""
import argparse
import hashlib
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper

SOURCE_SHA256 = "35889c006b401621575a87cfcc552d68e55a874c90075ce45f967dafc20756eb"


def fuse_attention(graph):
    """[1,N,1] と [1,N,C] の積の総和を [1,1,N] × [1,N,C] に変える。"""
    nodes = []
    count = 0
    for node in graph.node:
        if node.op_type == "ReduceSum":
            product = nodes.pop()
            if product.op_type != "Mul" or product.output[0] != node.input[0]:
                raise ValueError("注意機構の加重和が想定と異なります")
            node = helper.make_node("FusedMatMul", product.input, node.output, domain="com.microsoft", transA=1)
            count += 1
        nodes.append(node)
    if count != 4:
        raise ValueError("加重和の個数が想定と異なります")
    graph.ClearField("node")
    graph.node.extend(nodes)


def fuse_classifiers(graph):
    """同じ特徴を使う分類器を列方向に結合し、ゼロ埋めで積和演算を増やさずに出力する。"""
    params = {v.name: v for v in graph.initializer}
    remove = {"illustration", "evidence", "references", "blood_logit",
              "mean_1_evidence", "detail_evidence", "mean_1_unit_similarity", "detail_unit_similarity"}
    for node in list(graph.node):
        if node.output[0] in remove:
            graph.node.remove(node)
    for output in list(graph.output):
        if output.name in remove:
            graph.output.remove(output)

    def take(name):
        value = params.pop(name)
        array = numpy_helper.to_array(value)
        graph.initializer.remove(value)
        return array

    for source, output in (("mean_1", "semantic"), ("detail", "texture"), ("art", "illustration")):
        if source == "art":
            features = "art_input"
            weights = [take("art_weights"), take("blood_weight")]
            biases = [take("art_bias"), take("blood_bias")]
        else:
            features = source + "_unit"
            weights = [take(source + "_weights"), take(features + "_references")]
            biases = [take(source + "_bias"), np.zeros(2, dtype=np.float32)]
        inputs = [features]
        for suffix, values in (("_weights", weights), ("_bias", biases)):
            name = output + suffix
            graph.initializer.append(numpy_helper.from_array(np.concatenate(values, axis=-1), name))
            inputs.append(name)
        graph.node.append(helper.make_node("Gemm", inputs, [output]))
        graph.output.append(helper.make_tensor_value_info(output, TensorProto.FLOAT, [1, 5]))


def verify_outputs(original, fused):
    """Android と同じ列順で各出力を復元し、係数の並び違いを保存前に検出する。"""
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    before, after = [
        ort.InferenceSession(blob, options, providers=["CPUExecutionProvider"])
        for blob in (original, fused)
    ]
    rng = np.random.default_rng(42)
    for _ in range(3):
        feeds = {"normalized_image": rng.standard_normal((1, 3, 224, 224), dtype=np.float32)}
        original_outputs = before.run(["probabilities", "evidence", "references", "illustration"], feeds)
        probabilities, semantic, texture, art = after.run(
            ["probabilities", "semantic", "texture", "illustration"], feeds
        )
        restored = [
            probabilities,
            np.hstack((semantic[:, :3], texture[:, :3], art[:, 2:])),
            np.hstack((semantic[:, 3:], texture[:, 3:])),
            art[:, :2],
        ]
        for expected, actual in zip(original_outputs, restored, strict=True):
            np.testing.assert_allclose(actual, expected, atol=1e-4, rtol=1e-5, equal_nan=False)


def optimize(source: Path, output: Path):
    """検証対象と同じ学習済みモデルにだけ変換を適用する。"""
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != SOURCE_SHA256:
        raise ValueError("統合前の学習済みモデルが異なります")
    model = onnx.load_from_string(data)
    fuse_attention(model.graph)
    fuse_classifiers(model.graph)
    onnx.checker.check_model(model, full_check=True)
    fused = model.SerializeToString()
    verify_outputs(data, fused)
    output.write_bytes(fused)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    optimize(args.source, args.output)
