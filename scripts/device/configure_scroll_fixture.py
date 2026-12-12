"""検証用アプリだけで、通信のないスクロール比較条件を選ぶ。"""
import json
import re
import time
from android_device import create_device_argument_parser
from scroll_device import ScrollDevice


def select_while_scrolling(device, label, down=True):
    """現在の階層にある選択肢を探し、表示位置を確認してタップする。"""
    for _ in range(12):
        nodes = device.nodes()
        if device.tap(label, nodes):
            return nodes
        device.scroll(nodes, down=down)
    raise RuntimeError('検証条件が見つかりません: ' + label)


def main():
    """本文種類と繰り返しを設定し、証拠の保存後に画面を保護する。"""
    parser = create_device_argument_parser(__doc__)
    parser.add_argument('--body', choices=['short', 'long', 'mixed', 'wrapped', 'aa'], required=True)
    parser.add_argument('--header', choices=['normal', 'mixed'], default='normal')
    parser.add_argument('--repetitions', choices=[1, 5, 20, 100], type=int, default=100)
    args = parser.parse_args()
    if not args.package.startswith('com.patatan168.oreboardbrowser.'):
        parser.error('検証用パッケージを指定してください')
    d = ScrollDevice(args.serial, args.package, args.output)
    with d.batch():
        d.click('画面保護中', long=True)
        # 設定の先頭へ戻り、ヘッダー側の同名選択肢と本文側を区別する。
        for _ in range(12):
            nodes = d.nodes()
            if any(n.get('text') == 'レス表示検証' and d.bounds(n)[1] > 0 for n in nodes):
                break
            d.scroll(nodes, down=False)
        if not d.tap('検証条件を選ぶ'):
            assert any(n.get('text') == '検証条件を閉じる' for n in d.nodes())
        select_while_scrolling(d, '通常' if args.header == 'normal' else '全パターン', down=False)
        for _ in range(12):
            nodes = d.nodes()
            switch = next((n for n in nodes if n.get('content-desc') == '自作の画像・動画も含める' and 0 < d.bounds(n)[1] < d.height - 250), None)
            if switch is not None:
                if switch.get('checked') == 'true':
                    d.click('自作の画像・動画も含める')
                break
            d.scroll(nodes)
        else:
            raise RuntimeError('メディア条件が見つかりません')
        label = {'short': '短文', 'long': '長文・段階描画', 'mixed': '全パターン', 'wrapped': '日本語の折り返し', 'aa': '短いAA'}[args.body]
        select_while_scrolling(d, label)
        select_while_scrolling(d, f'{args.repetitions}回')
        options = select_while_scrolling(d, '検証スレッドを開く')
        count_label = next(n.get('text') for n in options if n.get('text', '').startswith('検証スレッドを開く（'))
        response_count = int(re.search(r'（(\d+)レス）', count_label).group(1))
        (d.output / 'fixture-options.json').write_text(json.dumps({'header': args.header, 'body': args.body, 'repetitions': args.repetitions, 'responseCount': response_count}, indent=2))
        time.sleep(1)
        nodes = d.snapshot('fixture')
        assert any(n.get('text', '').startswith('レス表示検証：') for n in nodes)
        d.click('前の画面に戻る')
    print('FIXTURE PASS; display protected')


if __name__ == '__main__':
    main()
