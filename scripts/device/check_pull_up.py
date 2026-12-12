"""実機上で本番の末尾更新判定を使う5ケースを実行する。通信と保存は行わない。"""
from android_device import AndroidDevice, create_device_argument_parser
p = create_device_argument_parser(__doc__)
a = p.parse_args()
d = AndroidDevice(a.serial, a.package, a.output)
with d.batch():
    d.click('画面保護中', long=True)
    for _ in range(6):
        nodes = d.nodes()
        if d.tap('引っ張り更新を擬似検証', nodes):
            break
        d.scroll(nodes, down=False)
    else:
        raise RuntimeError('引っ張り更新の検証ボタンがありません')
    for _ in range(3):
        nodes = d.nodes()
        if any('成功：5 / 5件' == n.get('text') for n in nodes):
            break
        d.tap('引っ張り更新を擬似検証', nodes)
    nodes = d.snapshot('result')
    if not any('成功：5 / 5件' == n.get('text') for n in nodes):
        d.scroll(nodes)
        nodes = d.snapshot('result-scrolled')
    assert any('成功：5 / 5件' == n.get('text') for n in nodes)
print('PULL UP 5/5 PASS')
