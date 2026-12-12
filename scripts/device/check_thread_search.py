"""同じ検証スレッドで初回表示・検索解除後の末尾ボタンと到達位置を確認する。"""
import re
import time
from android_device import AndroidDevice, create_device_argument_parser
p = create_device_argument_parser(__doc__)
p.add_argument('--mode', choices=['initial', 'search'], default='search')
a=p.parse_args()
d=AndroidDevice(a.serial,a.package,a.output)
with d.batch():
    d.open_response_layout_fixture()
    if a.mode == 'search':
        d.click('検索を開く')
        nodes=d.nodes()
        entry=next(n for n in nodes if n.get('class')=='android.widget.EditText')
        left,top,right,bottom=d.bounds(entry)
        d.run('shell','input','tap',str((left+right)//2),str((top+bottom)//2))
        d.run('shell','input','text','NO_MATCH_DEBT_20260915')
        d.run('shell','input','keyevent','4')
        time.sleep(.6)
        nodes=d.snapshot('filtered')
        assert any(n.get('text')=='NO_MATCH_DEBT_20260915' for n in nodes)
        assert not any(n.get('text')=='短い本文です。' for n in nodes)
        assert any(n.get('content-desc')=='末尾へ' and n.get('enabled')=='false' for n in nodes)
        d.click('検索を閉じる')
        time.sleep(.6)
        nodes=d.snapshot('restored')
        assert any(n.get('text')=='短い本文です。' for n in nodes)
    nodes=d.snapshot('ready')
    button=next(n for n in nodes if n.get('content-desc')=='末尾へ')
    assert button.get('enabled')=='true', '表示済みのレスへ末尾ボタンで移動できません'
    d.click('末尾へ')
    time.sleep(1)
    nodes=d.snapshot('end')
    assert any(re.match(r'^182(?:\D|$)',n.get('text') or n.get('content-desc') or '') for n in nodes), '182レスの検証条件と末尾を確認してください'
print(a.mode.upper() + ' FOOTER END PASS')
