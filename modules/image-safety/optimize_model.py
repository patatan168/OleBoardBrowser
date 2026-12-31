"""Android用の1枚入力に固定し、端末ごとに行うグラフの最適化を減らす。"""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper


def fuse_gelu(model):
    """SwiftFormerの厳密なGELU式だけをONNX Runtimeの単一演算に置き換える。"""
    graph = model.graph
    scalars = {
        value.name: numpy_helper.to_array(value).item()
        for value in graph.initializer
        if value.data_type == TensorProto.FLOAT and not value.dims
    }
    nodes = []
    removed = set()
    for node in graph.node:
        if node.op_type == "Mul" and len(nodes) >= 4:
            div, erf, add, half = nodes[-4:]
            if (
                [div.op_type, erf.op_type, add.op_type, half.op_type] == ["Div", "Erf", "Add", "Mul"]
                and scalars.get(div.input[1]) == np.float32(np.sqrt(2))
                and erf.input[0] == div.output[0]
                and add.input[0] == erf.output[0]
                and scalars.get(add.input[1]) == 1
                and scalars.get(half.input[0]) == 0.5
                and half.input[1] == add.output[0]
                and list(node.input) == [div.input[0], half.output[0]]
            ):
                removed.update(part.output[0] for part in nodes[-4:])
                del nodes[-4:]
                node = helper.make_node("Gelu", [div.input[0]], node.output, domain="com.microsoft")
        nodes.append(node)
    used = {name for node in nodes for name in node.input} | {out.name for out in graph.output}
    if len(removed) != 80 or removed & used:
        raise ValueError("GELUの構造が想定と異なります")
    graph.ClearField("node")
    graph.node.extend(nodes)
    for value in list(graph.value_info):
        if value.name in removed:
            graph.value_info.remove(value)
    for value in list(graph.initializer):
        if value.name in scalars and value.name not in used:
            graph.initializer.remove(value)


def pack_weights(model):
    """大きな重みだけを半精度で保存し、演算には元と同じfloat32を渡す。"""
    graph = model.graph
    weights = {value.name: value for value in graph.initializer}
    restore = []
    for node in graph.node:
        if node.op_type not in ("Conv", "FusedConv", "Gemm"):
            continue
        name = node.input[1]
        weight = weights.pop(name, None)
        if weight is None or weight.data_type != TensorProto.FLOAT:
            continue
        values = numpy_helper.to_array(weight)
        # 小さな層と判定用の出力層は元の精度を保つ。
        if values.size < 2048 or (values.ndim == 2 and min(values.shape) < 16):
            continue
        packed = values.astype(np.float16)
        if not np.isfinite(packed).all():
            raise ValueError(f"半精度で表現できない重みです: {name}")
        weight.CopyFrom(numpy_helper.from_array(packed, name + "_packed"))
        # 定数だけのCastはセッション初期化時に畳み込める。
        restore.append(helper.make_node("Cast", [weight.name], [name], to=TensorProto.FLOAT))
    nodes = list(graph.node)
    graph.ClearField("node")
    graph.node.extend(restore + nodes)
    onnx.checker.check_model(model)


def simplify_attention(model):
    """注意機構の正規化では分母を複製せず、Divのブロードキャストを使う。"""
    graph = model.graph
    producers = {name: node for node in graph.node for name in node.output}
    constants = {v.name: numpy_helper.to_array(v) for v in graph.initializer if v.data_type == TensorProto.INT64}
    aliases = {}
    expanded = 0
    reshapes = {}
    nodes = []
    for node in graph.node:
        if node.op_type == "Expand":
            # ReduceL2が次元を残しているなら、元のテンソルとの除算で同じ形に戻せる。
            clip = producers[node.input[0]]
            norm = producers[clip.input[0]]
            consumers = [n for n in graph.node if node.output[0] in n.input]
            if (
                clip.op_type != "Clip"
                or norm.op_type != "ReduceL2"
                or any(a.name == "keepdims" and not a.i for a in norm.attribute)
                or len(consumers) != 1
                or consumers[0].op_type != "Div"
                or list(consumers[0].input) != [norm.input[0], node.output[0]]
            ):
                raise ValueError("正規化の分母以外のExpandは削除できません")
            expanded += 1
            aliases[node.output[0]] = node.input[0]
            continue
        for index, name in enumerate(node.input):
            node.input[index] = aliases.get(name, name)
        if node.op_type == "Reshape":
            # 同一の入力と固定形状を使う2本の射影で、先に整形した結果を共有する。
            shape = tuple(constants[node.input[1]])
            key = (node.input[0], shape)
            if key in reshapes and all(size > 0 for size in shape):
                aliases[node.output[0]] = reshapes[key]
                continue
            reshapes[key] = node.output[0]
        nodes.append(node)
    outputs = {value.name for value in graph.output}
    if expanded != 12 or len(aliases) - expanded != 4 or outputs.intersection(aliases):
        raise ValueError("注意機構の構造が想定と異なります")
    graph.ClearField("node")
    graph.node.extend(nodes)
    # 内部の古い形状情報を除き、入出力の型と固定寸法は維持する。
    graph.ClearField("value_info")
    used = {name for node in nodes for name in node.input} | outputs
    for value in list(graph.initializer):
        if value.name not in used:
            graph.initializer.remove(value)
    onnx.checker.check_model(model)


def externalize_normalization(model):
    """AndroidのRGB変換表と同じ正規化であることを確認して、入力を正規化済みCHWにする。"""
    graph = model.graph
    source, = graph.input
    constants = {value.name: value for value in graph.initializer}
    name = source.name
    for op, values in (("Div", 255), ("Sub", [0.485, 0.456, 0.406]), ("Div", [0.229, 0.224, 0.225])):
        node, = [n for n in graph.node if name in n.input]
        reference = np.asarray(values, dtype=np.float32)
        if reference.ndim:
            reference = reference.reshape(1, 3, 1, 1)
        weight = constants[node.input[1]]
        if (
            node.op_type != op
            or node.input[0] != name
            or not np.array_equal(numpy_helper.to_array(weight), reference)
        ):
            raise ValueError("RGBの正規化がSafetyTensorWriterと異なります")
        name = node.output[0]
        graph.node.remove(node)
        graph.initializer.remove(weight)
    source.name = "normalized_image"
    for node in graph.node:
        for i, value in enumerate(node.input):
            if value == name:
                node.input[i] = source.name
    onnx.checker.check_model(model)


def optimize(source: Path, output: Path):
    """CPU固有のレイアウト変換は端末側に残し、演算の融合までを事前に行う。"""
    if ort.__version__ != "1.24.3":
        raise ValueError("同梱モデルの再生成にはonnxruntime==1.24.3を使用してください")
    if source.resolve() == output.resolve():
        raise ValueError("最適化前のモデルとは別の出力先を指定してください")
    options = ort.SessionOptions()
    options.add_free_dimension_override_by_name("batch_size", 1)
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED
    with TemporaryDirectory() as directory:
        optimized = Path(directory) / "optimized.onnx"
        options.optimized_model_filepath = str(optimized)
        ort.InferenceSession(str(source), options, providers=["CPUExecutionProvider"])
        model = onnx.load(optimized)
    fuse_gelu(model)
    pack_weights(model)
    simplify_attention(model)
    externalize_normalization(model)
    onnx.save(model, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    optimize(args.source, args.output)
