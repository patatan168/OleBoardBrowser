"""同じ4000レスを保持し、黒い待機画面を挟んで継続スクロールの負荷を測る。"""
import json
import re
import subprocess
import time
from android_device import create_device_argument_parser
from scroll_device import ScrollDevice
from check_scroll_placeholders import stop_recording


def reveal_thread(device, fresh, fixture='heavy'):
    """初回だけ検証スレッドを開き、後続は設定モーダルを閉じて同じ一覧へ戻る。"""
    if any(n.get('content-desc') == '画面保護中' for n in device.nodes()):
        device.click('画面保護中', long=True)
    opening = False
    for _ in range(20):
        nodes = device.nodes()
        if fresh:
            label = '画像・AA・長文4000レスの継続スクロール検証' if fixture == 'heavy' else '通常文章4000レスの高速スクロール検証'
            if device.tap(label, nodes):
                fresh = False
                opening = True
                time.sleep(1)
            else:
                device.scroll(nodes, down=False)
        else:
            titles = [n.get('text', '') for n in nodes if n.get('text', '').startswith('レス表示検証：')]
            if titles:
                expected = '文章・画像・AA・長文' if fixture == 'heavy' else '通常の文章'
                if not any(expected in title for title in titles):
                    raise RuntimeError('指定と違う検証スレッドのため入力しません')
                return
            if opening:
                time.sleep(.5)
                continue
            if device.tap('設定カテゴリーへ戻る', nodes) or device.tap('設定を閉じる', nodes):
                continue
            raise RuntimeError('同じスレッドへ戻れません。新規スレッドは開きません')
    raise RuntimeError('検証スレッドが見つかりません')


def capture(device, fresh, burst, mode, record=True, fixture='heavy', steps=16, reveal=reveal_thread, bar_label='勢いグラフ付きレススクロールバー'):
    """入力列を録画し、画面保護の後に録画とメモリ統計を取り出す。"""
    remote = '/sdcard/ole-sustained-scroll.mp4'
    recording = None
    complete = False
    try:
        with device.batch():
            reveal(device, fresh, fixture)
            nodes = device.snapshot('start')
            viewport = max((device.bounds(n) for n in nodes if n.get('scrollable') == 'true'), key=lambda b: (b[2]-b[0])*(b[3]-b[1]))
            left, top, right, bottom = viewport
            bar = device.bounds(next(n for n in nodes if n.get('content-desc') == bar_label))
            device.run('shell', 'dumpsys', 'gfxinfo', device.package, 'reset')
            started = time.monotonic()
            if record:
                recording = subprocess.Popen(device.adb + ['shell', 'screenrecord', '--time-limit', '60', remote], stdout=subprocess.DEVNULL)
            time.sleep(.7)
            plan = []
            for step in range(steps):
                kind = 'scrollbar' if mode == 'scrollbar' or (mode == 'mixed' and step % 4 == 0) else 'content'
                if kind == 'scrollbar':
                    l, t, r, b = bar
                    x = (l+r)//2
                    fractions = [.01, .28, .55, .82, .99]
                    origin = fractions[(burst + step//4) % len(fractions)] if mode == 'mixed' else (.01 if step % 2 == 0 else .99)
                    destination = min(.99, origin+.18) if origin < .8 else max(.01, origin-.18)
                    if mode == 'scrollbar':
                        destination = .99 if step % 2 == 0 else .01
                    y1, y2 = round(t+(b-t)*origin), round(t+(b-t)*destination)
                    duration = 500
                else:
                    x = (left+right)//2
                    y1, y2 = round(top+(bottom-top)*.925), round(top+(bottom-top)*.075)
                    if (burst+step//4) % 2:
                        y1, y2 = y2, y1
                    duration = 16
                plan.append([x, y1, x, y2, duration, 50, kind])
            events = device.swipe_plan(plan)
            input_started_boot_ns = events[0]['downBootNs']
            input_ended_boot_ns = events[-1]['upBootNs']
            time.sleep(.5)
            (device.output/'frames.txt').write_text(device.run('shell', 'dumpsys', 'gfxinfo', device.package, 'framestats'))
            stopped = device.snapshot('stopped')
            if any(n.get('content-desc') == 'メディアビューアーを閉じる' for n in stopped):
                raise RuntimeError('ビューアーを開いたため、スクロール計測として扱いません')
            (device.output/'run.json').write_text(json.dumps({'fixture': {'heavy': 'heavy4000-large', 'ordinary': 'ordinary4000', 'boards': 'boards4000', 'threads': 'threads4000'}[fixture], 'inputProtocol': 'UiAutomation-down-four-or-more-moves-up', 'recorded': record, 'sameThread': True, 'burst': burst, 'input': mode, 'viewport': viewport, 'events': events, 'inputStartedBootNs': input_started_boot_ns, 'inputEndedBootNs': input_ended_boot_ns, 'stoppedSeconds': time.monotonic()-started}, indent=2))
            if recording is not None:
                stop_recording(device, remote)
        complete = True
    finally:
        if recording is not None:
            stop_recording(device, remote)
            recording.wait(timeout=35)
            try:
                if complete:
                    device.run('pull', remote, str(device.output/'scroll.mp4'))
            finally:
                device.run('shell', 'rm', '-f', remote)
    (device.output/'memory.txt').write_text(device.run('shell', 'dumpsys', 'meminfo', device.package))
    (device.output/'thermal.txt').write_text(device.run('shell', 'dumpsys', 'thermalservice'))


def main():
    """新しい検証用出力先で複数バーストを実行し、同じプロセスが継続した証拠を残す。"""
    parser = create_device_argument_parser(__doc__)
    parser.add_argument('--bursts', type=int, default=8)
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--no-record', action='store_true')
    parser.add_argument('--fixture', choices=['heavy', 'ordinary'], default='heavy')
    parser.add_argument('--steps', type=int, choices=[16, 32, 64, 128], default=16)
    parser.add_argument('--mode', choices=['content', 'scrollbar', 'mixed'], default='mixed')
    args = parser.parse_args()
    if not args.package.startswith('com.patatan168.oreboardbrowser.') or not 1 <= args.bursts <= 20:
        parser.error('検証用パッケージと1〜20バーストを指定してください')
    device = ScrollDevice(args.serial, args.package, args.output)
    if any(device.output.iterdir()):
        parser.error('既存の結果を上書きしません')
    initial_pid = device.run('shell', 'pidof', args.package).strip()
    started = time.monotonic()
    for burst in range(args.bursts):
        child = ScrollDevice(args.serial, args.package, str(device.output/f'burst-{burst:02}'))
        if child.run('shell', 'pidof', args.package).strip() != initial_pid:
            raise RuntimeError('計測中にプロセスが再起動しました')
        capture(child, not args.resume and burst == 0, burst, args.mode, not args.no_record, args.fixture, args.steps)
        print(f'BURST {burst} PASS; display protected; elapsed {time.monotonic()-started:.1f}s', flush=True)
    (device.output/'session.json').write_text(json.dumps({'sameThread': True, 'pid': initial_pid, 'bursts': args.bursts, 'elapsedSeconds': time.monotonic()-started, 'mode': args.mode, 'recorded': not args.no_record}, indent=2))


if __name__ == '__main__':
    main()
