"""同じ板・スレッド4000件を保持し、画面保護を挟んで高速スクロールを実測する。"""
import json
import time
from android_device import create_device_argument_parser
from scroll_device import ScrollDevice
from check_sustained_scroll import capture


def reveal_home(device, fresh, fixture):
    """一時画面の種別を確認し、継続時は同じ一覧を残した黒画面だけ閉じる。"""
    nodes = device.nodes()
    if any(n.get('content-desc') == '画面保護中' for n in nodes):
        # 長押し途中のModal終了が、戻った一覧の最初のタップへ影響しないようにする。
        device.run('shell', 'input', 'keyevent', '4')
    expected = 'ホーム一覧検証：' + ('板' if fixture == 'boards' else 'スレッド') + '4000件'
    label = ('板' if fixture == 'boards' else 'スレッド') + '4000件の高速スクロール検証'
    for _ in range(20):
        nodes = device.nodes()
        if any(n.get('text') == expected for n in nodes):
            return
        if not fresh:
            raise RuntimeError('指定した同じ一覧に戻れません。入力を止めます')
        if device.tap('ホーム一覧検証を閉じる', nodes):
            continue
        if device.tap(label, nodes):
            time.sleep(.6)
            continue
        device.scroll(nodes, down=False)
    raise RuntimeError('一覧検証の入口が見つかりません')


def main():
    """新規出力先だけに入力・録画・描画統計と同一プロセスの証拠を保存する。"""
    parser = create_device_argument_parser(__doc__)
    parser.add_argument('--fixture', choices=['boards', 'threads'], required=True)
    parser.add_argument('--mode', choices=['content', 'scrollbar', 'mixed'], default='mixed')
    parser.add_argument('--bursts', type=int, default=4)
    parser.add_argument('--steps', type=int, choices=[16, 64], default=16)
    parser.add_argument('--no-record', action='store_true')
    parser.add_argument('--resume', action='store_true')
    args = parser.parse_args()
    if not args.package.startswith('com.patatan168.oreboardbrowser.') or not 1 <= args.bursts <= 20:
        parser.error('検証用パッケージと1〜20区間を指定してください')
    device = ScrollDevice(args.serial, args.package, args.output)
    if any(device.output.iterdir()):
        parser.error('既存の結果を上書きしません')
    pid = device.run('shell', 'pidof', args.package).strip()
    started = time.monotonic()
    for burst in range(args.bursts):
        child = ScrollDevice(args.serial, args.package, device.output / f'burst-{burst:02}')
        if child.run('shell', 'pidof', args.package).strip() != pid:
            raise RuntimeError('計測中にプロセスが再起動しました')
        capture(child, burst == 0 and not args.resume, burst, args.mode, not args.no_record, args.fixture, args.steps, reveal_home, '一覧スクロールバー')
        print(f'BURST {burst} PASS; display protected', flush=True)
    (device.output / 'session.json').write_text(json.dumps({'sameList': True, 'pid': pid, 'bursts': args.bursts, 'fixture': args.fixture, 'mode': args.mode, 'recorded': not args.no_record, 'elapsedSeconds': time.monotonic() - started}, indent=2))


if __name__ == '__main__':
    main()
