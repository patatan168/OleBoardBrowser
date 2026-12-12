"""検証用アプリで履歴・メモの追加、検索、再表示を確認する。終了時は画面保護する。"""
from android_device import AndroidDevice
from history_fixture import HISTORY_SCREEN_NAMES, parse_history_fixture_args

args = parse_history_fixture_args(__doc__, ('seed', 'verify', 'absent'))
screen = HISTORY_SCREEN_NAMES[args.kind]
d = AndroidDevice(args.serial, args.package, args.output)
with d.batch():
    d.open_menu()
    d.click(f'{screen}, ›')
    if args.action == 'seed':
        for suffix in ['A', 'B']:
            title = args.prefix + '_' + suffix
            if args.kind == 'upload':
                d.click('画像URLをアップロード履歴へ追加')
                d.fill('追加する画像URL', 'https://example.com/' + title + '.png')
                d.fill('追加する画像のタイトル', title)
            else:
                d.click('任意のメモを追加')
                d.fill('追加するメモの検索用タイトル', title)
                d.fill('追加するメモの本文', title + '_body')
            d.click('追加')
    empty_label = 'アップロード履歴はまだありません' if args.kind == 'upload' else '保存したメモはまだありません'
    empty = any(n.get('text') == empty_label for n in d.nodes())
    if args.action != 'absent' or not empty:
        d.fill(f'{screen}を検索', args.prefix)
    nodes = d.snapshot(args.kind + '-' + args.action)
    if args.action == 'absent':
        assert not any(n.get('text', '').startswith(args.prefix + '_') for n in nodes)
    else:
        for suffix in ['A', 'B']:
            assert any(n.get('text') == args.prefix + '_' + suffix for n in nodes), suffix
    d.click(f'{screen}を閉じる')
print(args.kind + ' ' + args.action + ' PASS')
