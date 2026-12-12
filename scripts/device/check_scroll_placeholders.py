"""検証スレッドの同じ入力列を録画し、描画統計と停止後の本文を保存する。"""
import json
import re
import subprocess
import time
from android_device import create_device_argument_parser
from scroll_device import ScrollDevice


def stop_recording(device, remote):
    """この計測の録画だけを止め、前面が変わった失敗時にも録画を継続させない。"""
    result = subprocess.run(device.adb + ['shell', 'pidof', 'screenrecord'], capture_output=True, text=True, timeout=5)
    for pid in result.stdout.split():
        try:
            command = device.run('shell', 'cat', f'/proc/{pid}/cmdline')
            if remote in command:
                device.run('shell', 'kill', '-2', pid)
        except subprocess.CalledProcessError:
            # 上限時間や直前の停止で終了済みになったプロセスは操作しない。
            continue


def main():
    """検証用アプリだけを操作し、解析やファイル転送の前に画面を保護する。"""
    parser = create_device_argument_parser(__doc__)
    parser.add_argument('--duration', type=int, choices=[16, 30, 60, 120, 250, 500], default=250)
    parser.add_argument('--pattern', choices=['oscillate', 'advance'], default='oscillate')
    parser.add_argument('--swipes', type=int, choices=[12, 24], default=12)
    parser.add_argument('--span', type=float, choices=[.55, .85], default=.55)
    parser.add_argument('--fixture', choices=['selected', 'ordinary4000'], default='selected')
    parser.add_argument('--start-fraction', type=float, choices=[0, .5, .9, .99], default=0)
    parser.add_argument('--input', choices=['content', 'scrollbar'], default='content')
    args = parser.parse_args()
    if not args.package.startswith('com.patatan168.oreboardbrowser.'):
        parser.error('検証用パッケージを指定してください')
    device = ScrollDevice(args.serial, args.package, args.output)
    if (device.output / 'scroll.mp4').exists():
        parser.error('既存の録画を上書きしません。新しい出力先を指定してください')
    recording = None
    capture_complete = False
    remote = '/sdcard/ole-scroll-placeholder-check.mp4'
    events = []
    try:
        with device.batch():
            fixture_label = (
                '通常文章4000レスの高速スクロール検証' if args.fixture == 'ordinary4000' else '検証スレッドを開く'
            )
            device.open_response_layout_fixture(fixture_label, attempts=10)
            if device.tap('先頭へ'):
                time.sleep(1)
            else:
                for _ in range(10):
                    ready = device.nodes()
                    if any(re.match(r'^1(?:\(|\s)', n.get('text', '')) for n in ready):
                        break
                    time.sleep(.25)
                else:
                    raise RuntimeError('開始位置が先頭ではありません。検証スレッドを開き直してください')
                if args.fixture == 'ordinary4000' and not any('1/4000' in n.get('text', '') for n in ready):
                    raise RuntimeError('通常文章4000レスの全件解析を確認できません')
            if args.start_fraction > 0:
                scrollbar = next(n for n in device.nodes() if n.get('content-desc') == '勢いグラフ付きレススクロールバー')
                bar_left, bar_top, bar_right, bar_bottom = device.bounds(scrollbar)
                device.run('shell', 'input', 'tap', str((bar_left + bar_right) // 2), str(round(bar_top + (bar_bottom - bar_top) * args.start_fraction)))
                time.sleep(1)
            nodes = device.snapshot('start')
            targets = [device.bounds(n) for n in nodes if n.get('scrollable') == 'true']
            if not targets:
                raise RuntimeError('スクロール領域が見つかりません')
            left, top, right, bottom = max(targets, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
            x = str((left + right) // 2)
            high = str(round(top + (bottom - top) * (1 - args.span) / 2))
            low = str(round(bottom - (bottom - top) * (1 - args.span) / 2))
            if args.input == 'scrollbar':
                scrollbar = next(n for n in nodes if n.get('content-desc') == '勢いグラフ付きレススクロールバー')
                bar_left, bar_top, bar_right, bar_bottom = device.bounds(scrollbar)
                x = str((bar_left + bar_right) // 2)
                high = str(round(bar_top + (bar_bottom - bar_top) * .01))
                low = str(round(bar_bottom - (bar_bottom - bar_top) * .01))
            device.run('shell', 'dumpsys', 'gfxinfo', args.package, 'reset')
            log_start = float(device.run('shell', 'date', '+%s').strip())
            started = time.monotonic()
            recording_epoch = time.time()
            recording = subprocess.Popen(device.adb + ['shell', 'screenrecord', '--time-limit', '30', remote], stdout=subprocess.DEVNULL)
            time.sleep(.7)
            plan = [True, True, False, False] * (args.swipes // 4) if args.pattern == 'oscillate' else [True] * (args.swipes // 2) + [False] * (args.swipes // 2)
            if args.input == 'scrollbar':
                plan = [True, False] * (args.swipes // 2)
            for cycle in range(args.swipes // 4):
                if args.package not in device.focus():
                    raise RuntimeError('別アプリが前面になったため停止しました')
                for down in plan[cycle * 4:(cycle + 1) * 4]:
                    begin = time.monotonic() - started
                    moving_down = down if args.input == 'content' else not down
                    device.run('shell', 'input', 'swipe', x, low if moving_down else high, x, high if moving_down else low, str(args.duration))
                    events.append({'cycle': cycle, 'down': down, 'startSeconds': begin, 'endSeconds': time.monotonic() - started})
                    time.sleep(.25)
            time.sleep(1)
            stopped = device.snapshot('stopped')
            if not any(n.get('text', '').startswith('レス表示検証：') for n in stopped):
                raise RuntimeError('検証スレッドを離れています')
            (device.output / 'frames.txt').write_text(device.run('shell', 'dumpsys', 'gfxinfo', args.package, 'framestats'))
            (device.output / 'memory.txt').write_text(device.run('shell', 'dumpsys', 'meminfo', args.package))
            logs = device.run('logcat', '-d', '-v', 'epoch', '-s', 'OleScrollCoverage:I')
            current_logs = [line for line in logs.splitlines() if line.split() and line.split()[0].replace('.', '', 1).isdigit() and float(line.split()[0]) >= log_start]
            (device.output / 'coverage-native.log').write_text('\n'.join(current_logs) + '\n')
            commands = device.run('logcat', '-d', '-v', 'epoch', '-s', 'OleScrollCommand:I')
            current_commands = [line for line in commands.splitlines() if line.split() and line.split()[0].replace('.', '', 1).isdigit() and float(line.split()[0]) >= log_start]
            (device.output / 'command-native.log').write_text('\n'.join(current_commands) + '\n')
            gaps = device.run('logcat', '-d', '-v', 'epoch', '-s', 'OleScrollGap:I')
            current_gaps = [line for line in gaps.splitlines() if line.split() and line.split()[0].replace('.', '', 1).isdigit() and float(line.split()[0]) >= log_start]
            (device.output / 'gap-native.log').write_text('\n'.join(current_gaps) + '\n')
            (device.output / 'run.json').write_text(json.dumps({'package': args.package, 'durationMs': args.duration, 'input': args.input, 'pattern': args.pattern, 'span': args.span, 'fixture': args.fixture, 'startFraction': args.start_fraction, 'viewport': [left, top, right, bottom], 'recordingEpoch': recording_epoch, 'events': events, 'stoppedSeconds': time.monotonic() - started}, indent=2))
            device.require_foreground()
            stop_recording(device, remote)
        capture_complete = True
    finally:
        # batchのfinallyが先に画面を保護する。録画終了待ちと転送はその後に行う。
        if recording is not None:
            stop_recording(device, remote)
            recording.wait(timeout=35)
            try:
                if capture_complete:
                    device.run('pull', remote, str(device.output / 'scroll.mp4'))
            finally:
                # 別アプリへ切り替わった失敗録画を転送せず、端末上の一時録画も削除する。
                device.run('shell', 'rm', '-f', remote)
    print('SCROLL CAPTURE PASS; display protected')


if __name__ == '__main__':
    main()
