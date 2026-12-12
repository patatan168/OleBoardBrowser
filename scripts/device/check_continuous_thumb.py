"""実際のツマミをつかみ、離指しない16秒の大きな往復操作を同じプロセスで測る。"""
import json
import subprocess
import time
from android_device import create_device_argument_parser

import cv2
import numpy as np

from check_scroll_placeholders import stop_recording
from check_sustained_scroll import reveal_thread
from scroll_device import ScrollDevice


def thumb_center(image, bounds):
    """現在のバー内の青いツマミだけを検出する。色・寸法が不一致なら入力しない。"""
    left, top, right, bottom = bounds
    frame = cv2.imread(str(image))
    if frame is None or not (0 <= left < right <= frame.shape[1] and 0 <= top < bottom <= frame.shape[0]):
        raise ValueError('画面とバーの寸法が一致しません')
    region = frame[top:bottom, left:right].astype(np.int16)
    blue, green, red = region[:, :, 0], region[:, :, 1], region[:, :, 2]
    rows = np.where(((blue > green + 12) & (green > red + 10) & (blue > 70)).sum(axis=1) >= 25)[0]
    groups = np.split(rows, np.where(np.diff(rows) > 2)[0] + 1)
    valid = [group for group in groups if 30 <= len(group) <= 110]
    if len(valid) != 1:
        raise ValueError('青いツマミを一意に検出できません。暗色・Pixel 7の条件を確認してください')
    group = valid[0]
    return (left + right) // 2, top + int(group[len(group) // 2]), len(group)


def capture(device, fresh, fixture, segments, record):
    """録画・入力・描画統計を揃え、保護画面へ戻した後に動画とメモリ統計を回収する。"""
    remote = '/sdcard/ole-continuous-thumb.mp4'
    recording = None
    complete = False
    try:
        with device.batch():
            reveal_thread(device, fresh, fixture)
            nodes = device.snapshot('start')
            bar = device.bounds(next(n for n in nodes if n.get('content-desc') == '勢いグラフ付きレススクロールバー'))
            viewport = max((device.bounds(n) for n in nodes if n.get('scrollable') == 'true'), key=lambda b: (b[2]-b[0])*(b[3]-b[1]))
            x, y, height = thumb_center(device.output / 'start.png', bar)
            fractions = [.90, .10, .85, .15, .95, .05, .80, .20, .90, .10, .85, .15, .95, .05, .80, .50]
            points = [[x, y]] + [[x, round(bar[1] + (bar[3]-bar[1])*fraction)] for fraction in fractions * (segments // 16)]
            (device.output / 'thermal-start.txt').write_text(device.run('shell', 'dumpsys', 'thermalservice'))
            device.run('shell', 'dumpsys', 'gfxinfo', device.package, 'reset')
            started = time.monotonic()
            if record:
                recording = subprocess.Popen(device.adb + ['shell', 'screenrecord', '--time-limit', '40', remote], stdout=subprocess.DEVNULL)
            time.sleep(.7)
            events = device.swipe_plan([[x, y, *points[-1], 16000, 50, 'scrollbar', points]])
            time.sleep(.5)
            (device.output / 'frames.txt').write_text(device.run('shell', 'dumpsys', 'gfxinfo', device.package, 'framestats'))
            device.snapshot('stopped')
            (device.output / 'run.json').write_text(json.dumps({
                'fixture': fixture + '4000', 'input': 'scrollbar', 'recorded': record,
                'viewport': viewport, 'bar': bar, 'thumbHeight': height, 'points': points, 'events': events,
                'inputStartedBootNs': events[0]['downBootNs'], 'inputEndedBootNs': events[-1]['upBootNs'],
                'stoppedSeconds': time.monotonic()-started,
            }, indent=2))
            if recording is not None:
                stop_recording(device, remote)
        complete = True
    finally:
        if recording is not None:
            stop_recording(device, remote)
            recording.wait(timeout=30)
            try:
                if complete:
                    device.run('pull', remote, str(device.output / 'scroll.mp4'))
            finally:
                device.run('shell', 'rm', '-f', remote)
    (device.output / 'memory.txt').write_text(device.run('shell', 'dumpsys', 'meminfo', device.package))


def main():
    """検証用パッケージでプロセスの継続を確認し、各操作の間は画面を保護する。"""
    parser = create_device_argument_parser(__doc__)
    parser.add_argument('--bursts', type=int, default=3)
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--fixture', choices=['heavy', 'ordinary'], default='heavy')
    parser.add_argument('--segments', type=int, choices=[16, 64], default=64)
    parser.add_argument('--record-every', type=int, default=1)
    args = parser.parse_args()
    if not args.package.startswith('com.patatan168.oreboardbrowser.') or not 1 <= args.bursts <= 40 or args.record_every < 1:
        parser.error('検証用パッケージ、1〜40回、1以上の録画間隔を指定してください')
    device = ScrollDevice(args.serial, args.package, args.output)
    if any(device.output.iterdir()):
        parser.error('既存の結果を上書きしません')
    initial_pid = device.run('shell', 'pidof', args.package).strip()
    if not initial_pid:
        raise RuntimeError('検証アプリが起動していません')
    started = time.monotonic()
    for index in range(args.bursts):
        child = ScrollDevice(args.serial, args.package, str(device.output / f'burst-{index:02}'))
        if child.run('shell', 'pidof', args.package).strip() != initial_pid:
            raise RuntimeError('計測中にプロセスが再起動しました')
        capture(child, not args.resume and index == 0, args.fixture, args.segments, index % args.record_every == 0 or index == args.bursts - 1)
        if child.run('shell', 'pidof', args.package).strip() != initial_pid:
            raise RuntimeError('操作中にプロセスが再起動しました')
        print(f'BURST {index} COMPLETE; protected; elapsed {time.monotonic()-started:.1f}s', flush=True)
    (device.output / 'session.json').write_text(json.dumps({
        'pid': initial_pid, 'bursts': args.bursts, 'elapsedSeconds': time.monotonic()-started,
        'fixture': args.fixture, 'pathSegments': args.segments, 'recordEvery': args.record_every,
    }, indent=2))


if __name__ == '__main__':
    main()
