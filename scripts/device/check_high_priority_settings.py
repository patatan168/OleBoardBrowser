"""隔離版でソース・板別設定・書き込み履歴設定を操作し、各バッチ後に画面を保護する。"""
import time
import unicodedata
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--action', choices=['source-add', 'source-edit', 'identity-name', 'identity-mail', 'identity-search', 'history-on', 'history-off', 'history-cycle', 'verify-source', 'verify-identity', 'verify-history'], required=True)
a = p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
d = AndroidDevice(a.serial, a.package, a.output)


def settings(label):
    """対象カテゴリーを現在の表示範囲から選択する。"""
    d.open_menu()
    d.click('設定, ›')
    seek(label)


def seek(label):
    """現在の階層を確認しながら必要な項目までスクロールする。"""
    for _ in range(5):
        nodes = d.nodes()
        if d.tap(label, nodes):
            return
        d.scroll(nodes)
    raise RuntimeError('操作対象が見つかりません: ' + label)


def fill_identity(label, value):
    """IMEで変換された値を誤って期待値にしないよう、入力結果を確認する。"""
    d.fill(label, value, clear=True)
    actual = next(n.get('text') for n in d.nodes() if n.get('content-desc') == label)
    assert unicodedata.normalize("NFKC", actual) == value, (value, actual)
    return actual


def identity():
    """検証用の板別設定を開く。"""
    settings('名前・メール・検索')
    d.click('OLE_IDENTITY_Aの設定を編集')


with d.batch():
    if a.action.startswith('source') or a.action == 'verify-source':
        settings('板')
        if a.action == 'source-add':
            d.click('追加')
            d.fill('例: https://bbs.jpnkn.com/develop/', 'https://bbs.jpnkn.com/develop/')
            d.fill('空欄なら板情報から自動取得します', 'OLE_SOURCE_C')
            d.click('保存')
            time.sleep(.8)
            assert any(n.get('text') == 'OLE_SOURCE_C' for n in d.nodes())
        elif a.action == 'source-edit':
            d.click('OLE_SOURCE_Cを上へ移動')
            d.click('OLE_SOURCE_Cを上へ移動')
            d.click('OLE_SOURCE_Bを削除')
            d.click('削除')
            time.sleep(.4)
        else:
            names = [n.get('text') for n in d.nodes() if n.get('text', '').startswith('OLE_SOURCE_')]
            assert names == ['OLE_SOURCE_C', 'OLE_SOURCE_A'], names
    elif a.action.startswith('identity') or a.action == 'verify-identity':
        identity()
        if a.action == 'identity-name':
            fill_identity('名前を入力', 'A3')
            d.click('名前を追加')
            d.click('名前「A3」を上へ移動')
            d.click('名前「A1」を削除')
        elif a.action == 'identity-mail':
            seek('メール・認証情報を入力')
            fill_identity('メール・認証情報を入力', '12345')
            d.click('メール・認証情報を追加')
        elif a.action == 'identity-search':
            seek('お気に入り検索を入力')
            favorite = fill_identity('お気に入り検索を入力', '67890')
            d.click('お気に入り検索を追加')
            seek(f'お気に入り検索「{favorite}」を上へ移動')
            seek('お気に入り検索「keep」を削除')
        else:
            texts = [n.get('text') for n in d.nodes()]
            assert texts.index('A3') < texts.index('A2')
            assert 'A1' not in texts
    else:
        settings('書き込み履歴')
        nodes = d.nodes()
        switch = next(n for n in nodes if n.get('content-desc') == '書き込み履歴の保存を切り替え')
        targets = [False, True] if a.action == 'history-cycle' else [a.action != 'history-off']
        for expected in targets:
            if a.action != 'verify-history' and (switch.get('checked') == 'true') != expected:
                d.click('書き込み履歴の保存を切り替え')
            switch = next(n for n in d.nodes() if n.get('content-desc') == '書き込み履歴の保存を切り替え')
            assert (switch.get('checked') == 'true') == expected, switch.attrib
    d.snapshot('verified')
print('HIGH PRIORITY SETTINGS ' + a.action.upper() + ' PASS')
