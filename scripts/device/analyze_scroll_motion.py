"""Pixel 7の暗色検証録画から、つまみと本文の表示更新間隔を調べる。OpenCV/NumPyが必要。"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np


def summarize(intervals):
    """計測できた更新間隔だけを集計し、観測なしを成功値0にしない。"""
    if not intervals:
        return None
    return {
        'count': len(intervals),
        'medianMs': float(np.median(intervals)),
        'p95Ms': float(np.percentile(intervals, 95)),
        'maxMs': max(intervals),
        'over33ms': sum(value > 33.5 for value in intervals),
    }


def analyze(root):
    """画面階層のviewportと青いツマミを照合し、トラック端を除いた実際の録画PTSで集計する。"""
    run = json.loads((root / 'run.json').read_text())
    if run['input'] != 'scrollbar':
        raise ValueError('バー往復の録画を指定してください')
    left, top, right, bottom = run['viewport']
    capture = cv2.VideoCapture(str(root / 'scroll.mp4'))
    samples = []
    previous_body = None
    try:
        if not capture.isOpened():
            raise ValueError('録画を開けません')
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            timestamp = capture.get(cv2.CAP_PROP_POS_MSEC) / 1000
            if timestamp > run['stoppedSeconds']:
                break
            if not (0 <= left < right < frame.shape[1] and 0 <= top < bottom <= frame.shape[0]):
                raise ValueError('録画の寸法とviewportが一致しません')
            bar = frame[top:bottom, right + 4:min(frame.shape[1], right + 100)].astype(np.int16)
            blue, green, red = bar[:, :, 0], bar[:, :, 1], bar[:, :, 2]
            mask = (blue > green + 12) & (green > red + 10) & (blue > 70)
            rows = np.where(mask.sum(axis=1) >= 25)[0]
            groups = np.split(rows, np.where(np.diff(rows) > 2)[0] + 1)
            valid = [group for group in groups if 30 <= len(group) <= 110]
            thumb_y = top + int(max(valid, key=len)[0]) if valid else None
            body = cv2.resize(cv2.cvtColor(frame[top + 10:bottom - 10, left + 40:right - 40], cv2.COLOR_BGR2GRAY), (90, 180))
            difference = float(np.abs(body.astype(np.int16) - previous_body.astype(np.int16)).mean()) if previous_body is not None else None
            samples.append({'time': timestamp, 'thumbY': thumb_y, 'bodyDifference': difference})
            previous_body = body
    finally:
        capture.release()
    if not samples:
        raise ValueError('解析フレームがありません')
    tracked = sum(sample['thumbY'] is not None for sample in samples)
    if tracked / len(samples) < .95:
        raise ValueError('青いツマミを95%以上のフレームで追跡できません。色と寸法を再校正してください')
    thumb_intervals = []
    body_intervals = []
    last_thumb = None
    last_body = None
    for previous, current in zip(samples, samples[1:]):
        if any(sample['thumbY'] is None or not top + 15 < sample['thumbY'] < bottom - 85 for sample in (previous, current)):
            last_thumb = None
            last_body = None
            continue
        if abs(current['thumbY'] - previous['thumbY']) > 1:
            if last_thumb is not None:
                thumb_intervals.append((current['time'] - last_thumb) * 1000)
            last_thumb = current['time']
        if current['bodyDifference'] > 2:
            if last_body is not None:
                body_intervals.append((current['time'] - last_body) * 1000)
            last_body = current['time']
    result = {
        'frames': len(samples),
        'thumbTrackedFrames': tracked,
        'thumbUpdates': summarize(thumb_intervals),
        'bodyUpdates': summarize(body_intervals),
        'limitation': 'Pixel 7・1080px幅・暗色の青いツマミ向けの録画内指標。gfxinfoのjankや入力遅延とは異なる。トラック端を除く。録画PTSとhost入力時刻の原点は一致しないため入力時刻で区切らない。',
    }
    (root / 'motion-samples.json').write_text(json.dumps(samples))
    (root / 'motion.json').write_text(json.dumps(result, indent=2, ensure_ascii=False))
    return result


def main():
    """既存のバー検証録画を解析する。端末への入力や画面取得は行わない。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('runs', nargs='+', type=Path)
    args = parser.parse_args()
    for root in args.runs:
        print(json.dumps({'run': str(root), **analyze(root)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
