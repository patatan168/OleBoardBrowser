"""検証用バックアップの設定をUIから保存し、再起動後の選択・有効状態を確認する。"""
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--kind', choices=['upload', 'ng', 'aliases'], required=True)
p.add_argument('--action', choices=['edit', 'verify'], required=True)
a = p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
d = AndroidDevice(a.serial, a.package, a.output)


def find_control(marker, control_class):
    """検証用項目と対象コントロールを含む最小の行から、現在の操作範囲を取得する。"""
    for _ in range(9):
        nodes = d.nodes()
        rows = []
        for node in nodes:
            children = list(node.iter('node'))
            if not any(marker in (c.get('text', '') + c.get('content-desc', '')) for c in children):
                continue
            controls = [c for c in children if c.get('class') == control_class]
            if len(controls) == 1:
                left, top, right, bottom = d.bounds(node)
                rows.append(((right-left)*(bottom-top), controls[0]))
        if rows:
            target = min(rows, key=lambda row: row[0])[1]
            left, top, right, bottom = d.bounds(target)
            if 0 < (top+bottom)//2 < d.height:
                return target
        # Androidが行のViewを省略した場合は、検証用文字列と同じ行のスイッチを現在の範囲から特定する。
        anchors = [n for n in nodes if n.get('text') == marker]
        if control_class == 'android.widget.Switch' and len(anchors) == 1:
            _, top, _, bottom = d.bounds(anchors[0])
            center = (top+bottom)//2
            nearby = [n for n in nodes if n.get('class') == control_class
                      and abs((d.bounds(n)[1]+d.bounds(n)[3])//2-center) <= (bottom-top)*3
                      and 0 < (d.bounds(n)[1]+d.bounds(n)[3])//2 < d.height]
            if len(nearby) == 1:
                return nearby[0]
        d.scroll(nodes)
    raise RuntimeError('対象の設定が見つかりません: ' + marker)


with d.batch():
    d.open_menu()
    if a.kind == 'upload':
        d.click('設定, ›')
        d.click('アップロード')
        control = find_control('Litterbox', 'android.widget.RadioButton')
        if a.action == 'edit':
            left, top, right, bottom = d.bounds(control)
            d.run('shell', 'input', 'tap', str((left+right)//2), str((top+bottom)//2))
            for _ in range(8):
                nodes = d.nodes()
                if d.tap('保存', nodes):
                    break
                d.scroll(nodes)
            else:
                raise RuntimeError('保存ボタンが見つかりません')
            time.sleep(.5)
            nodes = d.snapshot('saved')
            assert any(n.get('text') == 'アップロード設定を保存しました' for n in nodes)
        else:
            assert control.get('checked') == 'true', '保存後のLitterbox選択が保持されていません'
            d.snapshot('verified')
    else:
        label, marker = ('NG設定', 'OLE_SETTINGS_SAFETY_NG') if a.kind == 'ng' else ('名前付け設定', 'OLE_SETTINGS_SAFETY_ID')
        d.click(label + ', ›')
        control = find_control(marker, 'android.widget.Switch')
        if a.action == 'edit':
            assert control.get('checked') == 'true'
            left, top, right, bottom = d.bounds(control)
            d.run('shell', 'input', 'tap', str((left+right)//2), str((top+bottom)//2))
            time.sleep(.5)
            control = find_control(marker, 'android.widget.Switch')
        assert control.get('checked') == 'false', '保存後の無効状態が保持されていません'
        d.snapshot('verified')
print(a.kind.upper() + ' ' + a.action.upper() + ' PASS')
