"""ホームの履歴・検索・板遷移を現在のUIラベルから操作し、元の一覧へ戻す。"""
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--action', choices=['history', 'board'], required=True)
p.add_argument('--board-label')
a = p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
if a.action == 'board' and not a.board_label:
    raise SystemExit('--board-label に現在の板行のラベルを指定してください。')
d = AndroidDevice(a.serial, a.package, a.output)

with d.batch():
    d.open_menu()
    d.click('メニューを閉じる')
    before = d.snapshot('home')
    assert any(n.get('content-desc', '').startswith('板一覧を切り替える。') for n in before)
    if a.action == 'history':
        d.click('閲覧履歴')
        nodes = d.snapshot('history')
        assert any(n.get('content-desc') == '履歴更新' for n in nodes)
        d.click('板一覧')
        d.click('検索を開く')
        d.run('shell', 'input', 'keyevent', '4')
        if any(n.get('class') == 'android.widget.EditText' for n in d.nodes()):
            d.run('shell', 'input', 'keyevent', '4')
        time.sleep(.4)
        assert not any(n.get('class') == 'android.widget.EditText' for n in d.nodes())
    else:
        d.click(a.board_label)
        for _ in range(5):
            nodes = d.nodes()
            if any(n.get('content-desc') == 'スレッド更新' and n.get('enabled') == 'true' for n in nodes):
                break
            time.sleep(.5)
        assert any(n.get('content-desc') == 'スレッド更新' and n.get('enabled') == 'true' for n in nodes)
        d.snapshot('board')
        d.run('shell', 'input', 'keyevent', '4')
        time.sleep(.4)
    nodes = d.snapshot('returned')
    assert any(n.get('content-desc', '').startswith('板一覧を切り替える。') for n in nodes)
    assert any(n.get('content-desc') == '閲覧履歴' for n in nodes)
print('HOME ' + a.action.upper() + ' PASS')
