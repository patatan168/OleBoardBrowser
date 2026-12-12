"""検証用のお気に入りを追加・並べ替え・削除し、表示順と再起動後の保存値を確認する。"""
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
p.add_argument('--action',choices=['add','edit','verify'],required=True)
a=p.parse_args()
if not a.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
d=AndroidDevice(a.serial,a.package,a.output)
first='OLE_FAVORITE_A'
second='OLE_FAVORITE_B'
added='BBS.JPNKN.COM 開発掲示板'


def settings():
    """お気に入りの設定を、現在のアクセシビリティ階層から開く。"""
    d.open_menu()
    d.click('設定, ›')
    d.click('お気に入り板')
    time.sleep(.3)


def order():
    """設定一覧の画面上の並び順を取得する。"""
    nodes=d.nodes()
    return [n.get('text') for n in nodes if n.get('text') in (first,second,added)]


with d.batch():
    if a.action=='add':
        d.open_menu()
        d.click('メニューを閉じる')
        nodes=d.nodes()
        switcher=next(n for n in nodes if n.get('content-desc','').startswith('板一覧を切り替える。'))
        d.click(switcher.get('content-desc'))
        d.click('OLE_FAVORITE_SOURCE')
        time.sleep(1)
        nodes=d.nodes()
        row=next(n for n in nodes if n.get('content-desc','').startswith(added) and n.get('clickable')=='true')
        d.click(row.get('content-desc'),long=True)
        d.click('☆ お気に入りへ追加')
        settings()
        assert order()==[first,second,added],order()
    else:
        settings()
        if a.action=='edit':
            assert order()==[first,second,added],order()
            d.click(added+'を上へ移動')
            d.click(added+'を上へ移動')
            assert order()==[added,first,second],order()
            d.click(second+'をお気に入りから削除')
            d.click('削除')
            time.sleep(.5)
        assert order()==[added,first],order()
    d.snapshot('verified')
print('FAVORITES '+a.action.upper()+' PASS')
