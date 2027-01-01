"""既存の正規化済み特徴を使って下半身の露出と構図を別々に学習する。"""
import argparse
from pathlib import Path

import numpy as np
import onnx

from adult_illustrations import pair
from cc0_data import clothing_samples, verified
from lower_illustrations import TRAIN, triplet
from train_contrasts import export, extract, fit, resize

BASE = "7939622dcbd33149d4eced2a497ed76f8cc7f77f1bc1da7290f043380b4ec5f5"


def examples(root):
    """新規の三つ組と既存の学習側の対照だけを使用する。"""
    for seed in range(TRAIN):
        for label, image in triplet(seed):
            yield label, np.asarray(image, np.float32)
    for seed in range(128):
        for _, image in pair(seed):
            yield "upper", np.asarray(image, np.float32)
    for raw in clothing_samples(root):
        yield "anime", resize(raw)


def train(model, root, output):
    """露出の差は同じ構図内で学習し、無関係な絵に適用しないための判別も追加する。"""
    expected = {"shorts": TRAIN, "swim": TRAIN, "bare": TRAIN, "upper": 256, "anime": 319}
    tasks = [
        (["bare"], ["shorts", "swim"], 3),
        (["bare", "shorts", "swim"], ["upper", "anime"], 2),
    ]
    labels, features = extract(model, examples(root), expected)
    export(model, *fit(labels, features, tasks), output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("base", "cc0", "output"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    train(onnx.load(verified(args.base, BASE)), args.cc0, args.output)
