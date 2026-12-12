"""検証用アプリのバックアップをOSのファイル選択画面で書き出し・読み戻す。"""
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--action', choices=['export', 'import'], required=True)
p.add_argument('--file', default='debt-restore.json')
args = p.parse_args()
if not args.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
if '/' in args.file or not args.file.endswith('.json'):
    raise SystemExit('JSONファイル名だけを指定してください。')
d = AndroidDevice(args.serial, args.package, args.output)
backup_folder = '/sdcard/Documents/OleDebtCheck'
# 同名の既存ファイルではなく、この操作で新規作成されたバックアップを回収する。
before_files = set(d.run('shell', 'ls', backup_folder).splitlines()) if args.action == 'export' else set()
with d.batch():
    try:
        d.open_menu()
        d.click('設定, ›')
        for _ in range(7):
            nodes = d.nodes()
            if d.tap('バックアップ', nodes):
                break
            d.scroll(nodes)
        d.click('バックアップを書き出す' if args.action == 'export' else 'ファイルを選択')
        time.sleep(.6)
        # Documents/OleDebtCheckを事前に作成し、このディレクトリ内の検証ファイルだけを扱う。
        for _ in range(6):
            nodes = d.nodes()
            in_folder = any(n.get('text') == 'OleDebtCheck' and d.bounds(n)[1] < 300 for n in nodes)
            if args.action == 'export' and in_folder:
                d.click('このフォルダを使用')
                d.click('許可')
                break
            if args.action == 'import' and in_folder and d.tap(args.file, nodes):
                break
            if d.tap('OleDebtCheck', nodes) or d.tap('Documents', nodes):
                continue
            if d.tap('ルートを表示する', nodes):
                d.click(d.run('shell', 'getprop', 'ro.product.model').strip())
                continue
            raise RuntimeError('検証用フォルダへ到達できません')
        else:
            raise RuntimeError('ファイル選択が完了しませんでした')
        time.sleep(.8)
        if args.action == 'import':
            for _ in range(3):
                if d.tap('置き換える'):
                    break
                d.scroll()
            else:
                raise RuntimeError('復元確認が表示されません')
            time.sleep(1)
        expected = '設定バックアップを書き出しました' if args.action == 'export' else '設定をインポートしました'
        for _ in range(6):
            nodes = d.nodes()
            if any(n.get('text') == expected for n in nodes):
                break
            time.sleep(1)
        nodes = d.snapshot('result')
        if not any(n.get('text') == expected for n in nodes):
            d.scroll()
            nodes = d.snapshot('result-scrolled')
        assert any(n.get('text') == expected for n in nodes), expected
    finally:
        # この操作で開いたOSピッカーだけを閉じてアプリへ戻る。
        for _ in range(3):
            if 'documentsui' not in d.focus():
                break
            d.run('shell', 'input', 'keyevent', '4')
            time.sleep(.3)
if args.action == 'export':
    after_files = set(d.run('shell', 'ls', backup_folder).splitlines())
    created = [name for name in after_files-before_files if name.startswith('ole-board-browser-settings') and name.endswith('.json')]
    if len(created) != 1:
        raise RuntimeError('今回書き出したバックアップを一意に特定できません')
    d.run('pull', backup_folder + '/' + created[0], str(d.output / 'export.json'))
    print('EXPORTED FILE: ' + created[0])
print('BACKUP ' + args.action + ' PASS')
