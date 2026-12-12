"""同じ検証スレッドで表示モード・ポップアップ・画面復帰の状態を確認する。"""
import re
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--action', choices=['tree-popup', 'back'], required=True)
a = p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
d = AndroidDevice(a.serial, a.package, a.output)


with d.batch():
    d.open_response_layout_fixture()
    if a.action == 'tree-popup':
        d.click('ツリー表示')
        assert any(n.get('content-desc') == '通常表示' for n in d.nodes())
        d.snapshot('tree')
        d.click('通常表示')
        assert any(n.get('content-desc') == 'ツリー表示' for n in d.nodes())
        row = next(n for n in d.nodes() if re.fullmatch(r'1\(\d+\)', n.get('content-desc', '')))
        d.click(row.get('content-desc'))
        assert any(n.get('content-desc') == 'レスツリーを閉じる' for n in d.nodes())
        d.snapshot('popup')
        close_buttons = [n for n in d.nodes() if n.get('content-desc') == 'レスツリーを閉じる']
        close_button = min(close_buttons, key=lambda n: (d.bounds(n)[2]-d.bounds(n)[0])*(d.bounds(n)[3]-d.bounds(n)[1]))
        assert d.tap('レスツリーを閉じる', [close_button])
        assert not any(n.get('content-desc') == 'レスツリーを閉じる' for n in d.nodes())
        assert any(n.get('text') == '短い本文です。' for n in d.nodes())
    else:
        d.click('検索を開く')
        d.run('shell', 'input', 'keyevent', '4')
        d.click('検索を閉じる')
        d.click('前の画面に戻る')
        assert not any(n.get('text', '').startswith('レス表示検証：') for n in d.nodes())
    d.snapshot('verified')
print('THREAD STATE ' + a.action.upper() + ' PASS')
