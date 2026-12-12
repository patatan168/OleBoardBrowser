"""自動取得の対象行・対象外行が設定保存と復元・再起動に追従することをPixelで確認する。"""
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--action',choices=['verify','toggle'],default='verify')
p.add_argument('--expected',choices=['on','off'],required=True)
a=p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
d=AndroidDevice(a.serial,a.package,a.output)
expected=a.expected=='on'
target='開発スレッド その2'
non_target='テストスレッド'
marker='バックグラウンド自動取得対象'


def home():
    """設定からホームへ戻り、検証用のお気に入り板を開く。"""
    d.open_menu()
    d.click('メニューを閉じる')
    nodes=d.nodes()
    if any(target in n.get('content-desc','') for n in nodes):
        return
    switcher=next(n for n in nodes if n.get('content-desc','').startswith('板一覧を切り替える。'))
    d.click(switcher.get('content-desc'))
    d.click('★ お気に入り')
    nodes=d.nodes()
    board=next(n for n in nodes if 'BBS.JPNKN.COM 開発掲示板' in n.get('content-desc','') and n.get('clickable')=='true')
    d.click(board.get('content-desc'))
    time.sleep(1)


with d.batch():
    home()
    if a.action=='toggle':
        d.open_menu()
        d.click('設定, ›')
        for _ in range(8):
            nodes=d.nodes()
            if d.tap('自動取得・通知',nodes):
                break
            d.scroll(nodes)
        else:
            raise RuntimeError('自動取得・通知設定がありません')
        nodes=d.nodes()
        control=next(n for n in nodes if n.get('content-desc')=='バックグラウンドDAT取得を一括で切り替え')
        assert control.get('checked')==str(not expected).lower()
        d.click(control.get('content-desc'))
        time.sleep(.5)
        home()
    nodes=d.snapshot('verified')
    target_row=next(n for n in nodes if n.get('content-desc','').startswith(target+'、'))
    other_row=next(n for n in nodes if n.get('content-desc','').startswith(non_target+'、'))
    assert (marker in target_row.get('content-desc',''))==expected,'対象行の自動取得表示が設定と一致しません'
    assert marker not in other_row.get('content-desc',''),'対象外の行に自動取得表示があります'
    badges=[n for n in nodes if n.get('text')=='自動取得']
    assert bool(badges)==expected,'表示バッジが設定と一致しません'
print('HOME BACKGROUND '+a.action.upper()+' '+a.expected.upper()+' PASS')
