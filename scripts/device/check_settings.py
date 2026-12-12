"""設定詳細から戻る位置の保持と、メニューからの新規入場時の先頭表示を確認する。"""
from android_device import AndroidDevice, create_device_argument_parser
p = create_device_argument_parser(__doc__)
a = p.parse_args()
d = AndroidDevice(a.serial, a.package, a.output)
with d.batch():
    d.open_menu()
    d.click('設定, ›')
    start = d.snapshot('fresh')
    d.scroll(start)
    before = d.snapshot('before-detail')
    # 現在見えているカテゴリーのうち、ヘッダー直下で切れていない行を使う。
    entries = [n for n in before if n.get('content-desc', '').endswith(', ›') and 350 < d.bounds(n)[1] < 1300]
    target = entries[0]
    d.click(target.get('content-desc'))
    d.click('設定カテゴリーへ戻る')
    after = d.snapshot('after-detail')
    restored = next(n for n in after if n.get('content-desc') == target.get('content-desc'))
    assert abs(d.bounds(restored)[1] - d.bounds(target)[1]) <= 3, 'カテゴリー位置が変化しました'
    d.click('設定を閉じる')
    d.open_menu()
    d.click('設定, ›')
    fresh = d.snapshot('fresh-again')
    for n in start:
        if n.get('content-desc', '').endswith(', ›') and 350 < d.bounds(n)[1] < 1300:
            counterpart = next(x for x in fresh if x.get('content-desc') == n.get('content-desc'))
            assert abs(d.bounds(counterpart)[1] - d.bounds(n)[1]) <= 3
print('SETTINGS BACK AND FRESH ENTRY PASS')
