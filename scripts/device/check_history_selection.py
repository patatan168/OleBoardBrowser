"""識別子付き検証項目で検索中の選択削除と、再表示時の選択・期間初期化を確認する。"""
import contextlib
from android_device import AndroidDevice
from history_fixture import HISTORY_SCREEN_NAMES, parse_history_fixture_args

a = parse_history_fixture_args(__doc__)
d = AndroidDevice(a.serial, a.package, a.output)
upload = a.kind == 'upload'
screen = HISTORY_SCREEN_NAMES[a.kind]
menu = f'{screen}, ›'
search = f'{screen}を検索'
select = '削除する履歴を選択' if upload else '削除するメモを選択'
finish = 'アップロード履歴の選択削除を終了' if upload else 'メモの選択削除を終了'
close = f'{screen}を閉じる'


@contextlib.contextmanager
def batch(name):
    """各操作の保護完了と所要時間を記録する。"""
    with d.batch():
        yield
    (d.output / (name + '-batch.json')).write_text((d.output / 'last-batch.json').read_text())


with batch('selection'):
    d.open_menu()
    d.click(menu)
    d.fill(search, a.prefix + '_A')
    assert any(n.get('text') == a.prefix + '_A' for n in d.nodes())
    d.click(select)
    d.click('全選択')
    d.click('期間指定')
    d.click('期間選択の開始日、指定なし')
    d.click('設定')
    assert any(n.get('content-desc', '').startswith('期間選択の開始日、') and '指定なし' not in n.get('content-desc') for n in d.nodes())
    d.snapshot('period')
    d.click('キャンセル')
    d.click('選択したアップロード履歴1件を削除' if upload else '選択したメモ1件を削除')
    d.click('削除')
    d.fill(search, a.prefix, clear=True)
    nodes = d.snapshot('deleted')
    assert not any(n.get('text') == a.prefix + '_A' for n in nodes)
    assert any(n.get('text') == a.prefix + '_B' for n in nodes)
    if any(n.get('content-desc') == finish for n in nodes):
        d.click(finish)
    d.click(close)
with batch('reopen'):
    d.open_menu()
    d.click(menu)
    assert any(n.get('content-desc') == select for n in d.nodes())
    d.click(select)
    d.click('期間指定')
    nodes = d.snapshot('reopened')
    assert any(n.get('content-desc') == '期間選択の開始日、指定なし' for n in nodes)
    d.click('キャンセル')
    zero = '選択したアップロード履歴0件を削除' if upload else '選択したメモ0件を削除'
    assert any(n.get('content-desc') == zero and n.get('enabled') == 'false' for n in d.nodes())
    d.click(finish)
    d.click(close)
print(a.kind + ' SELECTION AND REOPEN PASS')
