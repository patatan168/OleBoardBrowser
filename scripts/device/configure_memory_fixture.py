"""メモリ計測用の一時検証条件を設定し、通常の182レス条件へ戻す操作も提供する。"""
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--restore', action='store_true')
a = p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    p.error('検証用パッケージを指定してください')
d = AndroidDevice(a.serial, a.package, a.output)
with d.batch():
    d.click('画面保護中', long=True)
    for _ in range(10):
        nodes = d.nodes()
        if d.tap('検証条件を選ぶ', nodes):
            break
        if any(n.get('content-desc') == '検証条件を閉じる' for n in nodes):
            break
        d.scroll(nodes, down=False)
    else:
        raise RuntimeError('検証条件を開けません')
    for _ in range(12):
        nodes = d.nodes()
        switch = next((n for n in nodes if n.get('content-desc') == '自作の画像・動画も含める'), None)
        if switch is not None:
            if (switch.get('checked') == 'true') != (not a.restore):
                d.click('自作の画像・動画も含める')
            break
        d.scroll(nodes)
    else:
        raise RuntimeError('メディア条件が見つかりません')
    for _ in range(8):
        nodes = d.nodes()
        if d.tap('1回' if a.restore else '20回', nodes):
            break
        d.scroll(nodes)
    else:
        raise RuntimeError('繰り返し条件が見つかりません')
    count = 182 if a.restore else 2000
    for _ in range(8):
        nodes = d.nodes()
        if any(n.get('content-desc') == '検証スレッドを開く' for n in nodes):
            assert any(n.get('text') == f'検証スレッドを開く（{count}レス）' for n in nodes)
            d.snapshot('options')
            d.click('検証スレッドを開く')
            break
        d.scroll(nodes)
    else:
        raise RuntimeError('指定条件のスレッドを開けません')
    time.sleep(1)
    nodes = d.snapshot('opened')
    assert any(n.get('text', '').startswith('レス表示検証：') for n in nodes)
    d.click('前の画面に戻る')
print(f'FIXTURE {count} RESPONSES PASS')
