"""一意な検証DATだけを追加し、再起動後の閲覧位置復元を確認して削除する。"""
import json
import re
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--prefix', required=True)
a = p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.') or not re.fullmatch(r'MEMORY_CHECK_[A-Z0-9_]+', a.prefix):
    p.error('検証用パッケージと一意なMEMORY_CHECK_識別子を指定してください')
d = AndroidDevice(a.serial, a.package, a.output)
filename = a.prefix + '.dat'
local = d.output / filename
remote = '/sdcard/Documents/OleDebtCheck/' + filename
local.write_text(''.join(f'Check<>sage<>2026/09/15 ID:MEMORY<>MEMROW_{i:04d}<br>Read position fixture<br>Line three<>{a.prefix if i == 1 else ""}\n' for i in range(1, 501)))
# この操作で作るファイルだけを扱い、既存ファイルへの上書きを拒否する。
existing = d.run('shell', 'ls', '/sdcard/Documents/OleDebtCheck').splitlines()
if filename in existing:
    raise RuntimeError('同名ファイルが存在します。新しい識別子を指定してください')
d.run('push', str(local), remote)


def open_archive():
    """メニューから今回の検証アーカイブだけを開く。"""
    d.open_menu()
    d.click('DATアーカイブ')
    time.sleep(.5)


def visible_marker(nodes):
    """上下の操作帯に隠れていない最初の本文番号と座標を取得する。"""
    rows = []
    for node in nodes:
        match = re.search(r'MEMROW_(\d{4})', node.get('text', ''))
        left, top, right, bottom = d.bounds(node)
        if match and top >= 300 and bottom <= d.height - 250 and right > left:
            rows.append((top, int(match.group(1))))
    if not rows:
        raise RuntimeError('表示中の検証本文を確認できません')
    top, number = min(rows)
    return {'number': number, 'top': top}


with d.batch():
    try:
        open_archive()
        assert not any(a.prefix in n.get('text', '') for n in d.nodes()), '同じ識別子のアーカイブがあります'
        d.click('DATをインポート')
        time.sleep(.6)
        for _ in range(8):
            nodes = d.nodes()
            if d.tap(filename, nodes):
                break
            if d.tap('OleDebtCheck', nodes) or d.tap('Documents', nodes):
                continue
            if d.tap('ルートを表示する', nodes):
                d.click(d.run('shell', 'getprop', 'ro.product.model').strip())
                continue
            raise RuntimeError('検証DATの選択先へ到達できません')
        else:
            raise RuntimeError('検証DATを選択できません')
        time.sleep(1)
        d.click(a.prefix)
        time.sleep(2)
        for _ in range(6):
            d.scroll()
        time.sleep(2)
        before = visible_marker(d.snapshot('before-close'))
        assert before['number'] > 10, '先頭以外へ移動できていません'
        d.click('前の画面に戻る')
    finally:
        for _ in range(3):
            if 'documentsui' not in d.focus():
                break
            d.run('shell', 'input', 'keyevent', '4')
            time.sleep(.3)
        if any(n.get('content-desc') == 'DATアーカイブを閉じる' for n in d.nodes()):
            d.click('DATアーカイブを閉じる')

# 保存完了後にプロセスを再作成し、メモリ内キャッシュだけでの復元を除外する。
time.sleep(2)
d.run('shell', 'am', 'force-stop', a.package)
d.run('shell', 'am', 'start', '-n', a.package + '/com.patatan168.oreboardbrowser.MainActivity')
time.sleep(2)
with d.batch():
    open_archive()
    d.click(a.prefix)
    time.sleep(3)
    after = visible_marker(d.snapshot('after-restart'))
    (d.output / 'comparison.json').write_text(json.dumps({'before': before, 'after': after}, indent=2))
    assert before['number'] == after['number'], '再起動後の本文番号が変化しました'
    assert abs(before['top'] - after['top']) <= 24, '再起動後の本文座標が24pxを超えて変化しました'
    d.click('前の画面に戻る')
    if any(n.get('content-desc') == 'DATアーカイブを閉じる' for n in d.nodes()):
        d.click('DATアーカイブを閉じる')
with d.batch():
    open_archive()
    d.click(a.prefix + 'を削除')
    d.click('削除')
    time.sleep(.8)
    assert not any(a.prefix in n.get('text', '') for n in d.snapshot('removed'))
    d.click('DATアーカイブを閉じる')
d.run('shell', 'rm', remote)
print('READ POSITION RESTART AND FIXTURE CLEANUP PASS')
