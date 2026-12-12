"""検証用Pixelで定期取得・通知設定の保存と再表示を確認し、操作後は画面を保護する。"""
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--action', choices=['enable', 'deny', 'allow', 'verify', 'disable'], required=True)
a = p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
d = AndroidDevice(a.serial, a.package, a.output)
bg = 'バックグラウンドDAT取得を一括で切り替え'
notification = '自分のレスへの返信通知を切り替え'


def switch(label, checked):
    """現在の階層からスイッチの保存後の状態を確認する。"""
    for _ in range(8):
        nodes = d.nodes()
        targets = [n for n in nodes if n.get('content-desc') == label]
        if targets:
            assert targets[0].get('checked') == str(checked).lower(), label + 'の値が違います'
            return
        d.scroll(nodes)
    raise AssertionError(label + 'が見つかりません')


with d.batch():
    d.open_menu()
    d.click('設定, ›')
    for _ in range(8):
        nodes = d.nodes()
        if d.tap('自動取得・通知', nodes):
            break
        d.scroll(nodes)
    else:
        raise RuntimeError('設定カテゴリーが見つかりません')
    time.sleep(.4)
    if a.action == 'enable':
        switch(bg, False)
        d.click(bg)
        time.sleep(.5)
        switch(bg, True)
        d.click('取得間隔を選択')
        d.click('2時間')
        time.sleep(.5)
        nodes = d.snapshot('saved')
        assert any(n.get('text') == '2時間' for n in nodes)
    elif a.action in ('deny', 'allow'):
        switch(notification, False)
        d.click(notification)
        time.sleep(.5)
        nodes = d.snapshot('permission')
        d.click('許可しない' if a.action == 'deny' else '許可')
        time.sleep(.5)
        switch(notification, a.action == 'allow')
        nodes = d.snapshot('saved')
        if a.action == 'deny':
            assert any(n.get('text') == '通知が許可されていません' for n in nodes)
    elif a.action == 'verify':
        switch(bg, True)
        switch(notification, True)
        nodes = d.snapshot('verified')
        assert any(n.get('text') == '2時間' for n in nodes)
    else:
        switch(bg, True)
        d.click(bg)
        time.sleep(.5)
        switch(bg, False)
        nodes = d.snapshot('disabled')
        assert not any(n.get('content-desc') == notification for n in nodes)
print('BACKGROUND ' + a.action.upper() + ' PASS')
