"""学習済みの ONNX を端末用 ORT に変換し、全出力を照合する。"""

from pathlib import Path
import tempfile

import numpy as np
import onnx
from onnx import numpy_helper
import onnxruntime as ort


def flatten_attention(graph):
    """1枚固定の注意機構を [位置数, チャンネル数] のまま計算し、各射影前後の整形を省く。"""
    params = {value.name: value for value in graph.initializer}
    aliases = {}
    nodes = []
    transposes = 0
    spatial_norms = 0
    for node in graph.node:
        for index, name in enumerate(node.input):
            node.input[index] = aliases.get(name, name)
        if node.op_type == "Reshape":
            shape = params[node.input[1]]
            dims = numpy_helper.to_array(shape)
            if shape.name.startswith(("gemm_input_shape", "gemm_output_shape")):
                # Gemm 前後で [N,C] と [1,N,C] を行き来する変換だけを除く。
                aliases[node.output[0]] = node.input[0]
                continue
            if len(dims) == 3 and dims[0] == 1:
                shape.CopyFrom(numpy_helper.from_array(dims[1:], shape.name))
        elif node.op_type == "Transpose":
            perm = next(a for a in node.attribute if a.name == "perm")
            if list(perm.ints) != [0, 2, 1]:
                raise ValueError("注意機構の転置軸が想定と異なります")
            perm.ints[:] = [1, 0]
            transposes += 1
        elif node.op_type == "ReduceL2":
            # チャンネル方向の -1 は不変。空間方向だけバッチ軸を除いた分ずらす。
            axes = numpy_helper.to_array(params[node.input[1]]).tolist()
            if axes == [1]:
                node.input[1] = "spatial_axis"
                spatial_norms += 1
            elif axes != [-1]:
                raise ValueError("正規化の軸が想定と異なります")
        nodes.append(node)
    if (len(aliases), transposes, spatial_norms) != (28, 8, 4):
        raise ValueError("注意機構の構成が想定と異なります")
    graph.ClearField("node")
    graph.node.extend(nodes)
    graph.initializer.append(numpy_helper.from_array(np.array([0], dtype=np.int64), "spatial_axis"))
    used = {name for node in nodes for name in node.input}
    for value in list(graph.initializer):
        if value.name not in used:
            graph.initializer.remove(value)


def export(source, destination):
    """端末の CPU に依存する変換や、FP16 定数の FP32 展開を保存しない。"""
    if ort.__version__ != "1.24.3":
        raise RuntimeError("モデル変換には onnxruntime 1.24.3 が必要です")
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        output = Path(temp, destination.name)
        options = ort.SessionOptions()
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
        options.intra_op_num_threads = 1
        original = ort.InferenceSession(str(source), options, providers=["CPUExecutionProvider"])
        model = onnx.load(source)
        flatten_attention(model.graph)
        onnx.checker.check_model(model, full_check=True)
        options.optimized_model_filepath = str(output)
        ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
        options.optimized_model_filepath = ""
        converted = ort.InferenceSession(str(output), options, providers=["CPUExecutionProvider"])
        names = [value.name for value in original.get_outputs()]
        rng = np.random.default_rng(71)
        for _ in range(3):
            inputs = {"normalized_image": rng.uniform(-2, 2, (1, 3, 224, 224)).astype(np.float32)}
            for a, b in zip(original.run(names, inputs), converted.run(names, inputs), strict=True):
                if not np.isfinite(b).all():
                    raise ValueError("変換後の出力に非有限値があります")
                np.testing.assert_array_equal(a, b, strict=True)
        output.replace(destination)


if __name__ == "__main__":
    export(Path("image-safety-xs.onnx"), Path("android/src/main/assets/image-safety-xs.ort"))
