"""識別子付きの検証項目だけを編集・削除し、他の検証項目の保持を確認する。"""
from android_device import AndroidDevice
from history_fixture import HISTORY_SCREEN_NAMES, parse_history_fixture_args


def open_entry_menu(device, title, upload):
    """完全一致する検証項目だけを長押しする。"""
    label = f'{title}のURLをコピー。長押しで操作' if upload else f'{title}。タップで本文をコピー、長押しで操作メニュー'
    device.click(label, long=True)


def delete_entry(device, title, upload):
    """指定した検証項目の削除を確定する。"""
    if upload:
        device.click(f'{title}の履歴を削除')
    else:
        open_entry_menu(device, title, upload)
        device.click('このメモを削除')
    device.click('削除')


def main():
    """検証項目を編集・削除し、バッチ終了時に画面保護へ戻す。"""
    args = parse_history_fixture_args(__doc__, ('edit-delete', 'cleanup'))
    screen = HISTORY_SCREEN_NAMES[args.kind]
    upload = args.kind == 'upload'
    first, second, edited = (f'{args.prefix}_{suffix}' for suffix in ('A', 'B', 'EDITED'))
    device = AndroidDevice(args.serial, args.package, args.output)
    with device.batch():
        device.open_menu()
        device.click(f'{screen}, ›')
        device.fill(f'{screen}を検索', args.prefix)
        if args.action == 'edit-delete':
            open_entry_menu(device, first, upload)
            device.click('タイトルを編集' if upload else 'メモを編集')
            title_input = 'アップロード履歴のタイトル' if upload else 'メモの検索用タイトル'
            device.fill(title_input, edited, clear=True)
            device.click('保存')
            assert any(node.get('text') == edited for node in device.snapshot('edited'))
            delete_entry(device, edited, upload)
            nodes = device.snapshot('deleted')
            assert not any(node.get('text') == edited for node in nodes)
            assert any(node.get('text') == second for node in nodes)
        else:
            for title in (first, second, edited):
                if any(node.get('text') == title for node in device.nodes()):
                    delete_entry(device, title, upload)
            nodes = device.snapshot('cleaned')
            assert not any(node.get('text', '').startswith(args.prefix + '_') for node in nodes)
        device.click(f'{screen}を閉じる')
    print(f'{args.kind} {args.action} PASS')


if __name__ == '__main__':
    main()
