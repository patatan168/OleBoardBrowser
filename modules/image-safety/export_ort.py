"""学習済みの ONNX を端末用 ORT に変換し、全出力を照合する。"""

from pathlib import Path
import tempfile

import numpy as np
import onnxruntime as ort


def export(source, destination):
    """端末の CPU に依存する変換や、FP16 定数の FP32 展開を保存しない。"""
    if ort.__version__ != "1.24.3":
        raise RuntimeError("モデル変換には onnxruntime 1.24.3 が必要です")
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        output = Path(temp, destination.name)
        options = ort.SessionOptions()
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
        options.intra_op_num_threads = 1
        options.optimized_model_filepath = str(output)
        original = ort.InferenceSession(str(source), options, providers=["CPUExecutionProvider"])
        options.optimized_model_filepath = ""
        converted = ort.InferenceSession(str(output), options, providers=["CPUExecutionProvider"])
        names = [value.name for value in original.get_outputs()]
        rng = np.random.default_rng(71)
        for _ in range(3):
            inputs = {"normalized_image": rng.uniform(-2, 2, (1, 3, 224, 224)).astype(np.float32)}
            for a, b in zip(original.run(names, inputs), converted.run(names, inputs), strict=True):
                np.testing.assert_allclose(a, b, rtol=1e-5, atol=1e-5, equal_nan=False)
        output.replace(destination)


if __name__ == "__main__":
    export(Path("image-safety-xs.onnx"), Path("android/src/main/assets/image-safety-xs.ort"))
