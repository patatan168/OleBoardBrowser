"""録画の仮線を色・位置・太さ・3種類の幅で検出し、確認用の画像も保存する。"""
import argparse
import json
import pathlib
import cv2
import numpy as np


def summarize_native(directory):
    """nativeの描画観測を集計する。ログ欠落は仮表示0として扱わない。"""
    path = directory / 'coverage-native.log'
    if not path.exists():
        return None
    records = []
    for line in path.read_text().splitlines():
        if '{' in line:
            records.append(json.loads(line[line.index('{'):]))
    if not records:
        return None
    return {
        'records': len(records),
        **{key: sum(row[key] for row in records) for key in ['draws', 'coverageGapDraws', 'skeletonLineDraws', 'distanceDp']},
        **{key: max(row[key] for row in records) for key in ['maximumGapDp', 'peakVelocityDpPerMs']},
        'limitation': 'native Viewの描画呼び出しと配置済み通知の不足。実セルが覆った仮線は録画で照合する。',
    }


def find_lines(frame, viewport, density, rgb):
    """本文の文字や区切り線を除き、native仮表示と一致する横長領域を返す。"""
    left, top, right, bottom = viewport
    crop = frame[top:bottom, left:right]
    # 同じ各色±12の判定をuint8上で行い、録画の全画素をint16へ複製しない。
    lower = np.array([max(0, value - 12) for value in rgb[::-1]], dtype=np.uint8)
    upper = np.array([min(255, value + 12) for value in rgb[::-1]], dtype=np.uint8)
    mask = cv2.inRange(crop, lower, upper)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    width = right - left
    expected_widths = [width * factor - 12 * density for factor in [.82, .69, .56]]
    lines = []
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        if abs(x - 12 * density) > 12:
            continue
        if abs(h - 7 * density) > 6:
            continue
        if min(abs(w - expected) for expected in expected_widths) > 18:
            continue
        if cv2.contourArea(contour) < w * h * .7:
            continue
        lines.append([left + x, top + y, w, h])
    return lines


def main():
    """全収録フレームを解析し、検出時刻・割合と目視照合用フレームを出力する。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=pathlib.Path)
    parser.add_argument('--rgb', default='218,222,227')
    parser.add_argument('--density', type=float, default=2.625)
    args = parser.parse_args()
    run = json.loads((args.directory / 'run.json').read_text())
    rgb = list(map(int, args.rgb.split(',')))
    capture = cv2.VideoCapture(str(args.directory / 'scroll.mp4'))
    if not capture.isOpened():
        raise RuntimeError('録画を読み込めないため、仮表示0とは判定できません')
    frames = []
    analyzed = 0
    saved = 0
    while True:
        success, frame = capture.read()
        if not success:
            break
        seconds = capture.get(cv2.CAP_PROP_POS_MSEC) / 1000
        if seconds > run['stoppedSeconds']:
            continue
        analyzed += 1
        lines = find_lines(frame, run['viewport'], args.density, rgb)
        if not lines:
            continue
        frames.append({'seconds': seconds, 'lines': lines})
        if saved < 8:
            cv2.imwrite(str(args.directory / f'placeholder-{saved}.png'), frame)
            saved += 1
    capture.release()
    if analyzed == 0:
        raise RuntimeError('解析対象フレームがなく、仮表示0とは判定できません')
    result = {'analyzedFrames': analyzed, 'placeholderFrames': len(frames), 'placeholderFrameRatio': len(frames) / max(1, analyzed), 'native': summarize_native(args.directory), 'rgb': rgb, 'density': args.density, 'detections': frames, 'limitation': '録画内の仮線の検出。native描画の全フレームや本文完成は別途確認する。色・寸法の校正と検出画像の目視照合が必要。'}
    (args.directory / 'placeholders.json').write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(json.dumps({k: v for k, v in result.items() if k != 'detections'}, ensure_ascii=False))


if __name__ == '__main__':
    main()
