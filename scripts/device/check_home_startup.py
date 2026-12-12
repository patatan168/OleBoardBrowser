"""起動時のお気に入り表示を検証し、TOP設定を元の値へ戻して再起動する。"""
import contextlib
import json
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
a = p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
d = AndroidDevice(a.serial, a.package, a.output)
original = None


@contextlib.contextmanager
def batch(name):
    """保護完了後の所要時間を操作ごとに保存する。"""
    with d.batch():
        yield
    (d.output / (name + '-batch.json')).write_text((d.output / 'last-batch.json').read_text())


def top_setting(value=None):
    """設定の現在値を読み、必要な場合だけ切り替えて保存完了を確認する。"""
    d.open_menu()
    d.click('設定, ›')
    d.click('お気に入り板')
    node = next(n for n in d.nodes() if n.get('content-desc') == 'お気に入り板をTOPにする')
    assert node.get('checked') in ('true', 'false')
    current = node.get('checked') == 'true'
    if value is not None and current != value:
        d.click('お気に入り板をTOPにする')
        time.sleep(.6)
        node = next(n for n in d.nodes() if n.get('content-desc') == 'お気に入り板をTOPにする')
        assert node.get('checked') == str(value).lower() and node.get('enabled') == 'true'
    return current


def restart(name, favorite):
    """対象アプリを再起動し、起動設定に対応した板一覧を確認する。"""
    with batch(name):
        d.run('shell', 'am', 'force-stop', a.package)
        d.run('shell', 'am', 'start', '-n', a.package + '/com.patatan168.oreboardbrowser.MainActivity')
        for _ in range(8):
            time.sleep(.5)
            nodes = d.nodes()
            if any(n.get('content-desc', '').startswith('板一覧を切り替える。') for n in nodes):
                break
        nodes = d.snapshot(name)
        label = next(n.get('content-desc') for n in nodes if n.get('content-desc', '').startswith('板一覧を切り替える。'))
        assert ('お気に入り' in label) == favorite, label


try:
    with batch('enable-top'):
        original = top_setting()
        (d.output / 'original.json').write_text(json.dumps({'favoriteBoardsAsTop': original}))
        if not original:
            d.click('お気に入り板をTOPにする')
            time.sleep(.6)
    restart('favorite-startup', True)
finally:
    if original is not None:
        with batch('restore-top'):
            top_setting(original)
            d.snapshot('restored-setting')
if original is not None:
    restart('restored-startup', original)
print('HOME STARTUP AND RESTORE PASS')
