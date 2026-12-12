"""同一プロセスで検証スレッドとメディア表示を反復し、位相別のメモリ生値を残す。"""
import json
import time
from android_device import AndroidDevice, create_device_argument_parser
from memory_metrics import parse_meminfo


def main():
    p = create_device_argument_parser(__doc__)
    p.add_argument('--responses', type=int, default=2000)
    p.add_argument('--minutes', type=float, default=30)
    p.add_argument('--continuous-display', action='store_true', help='利用者の許可がある場合だけ、巡回間の画面保護を省く')
    a = p.parse_args()
    if not a.package.startswith('com.patatan168.oreboardbrowser.') or not 0 < a.minutes <= 120 or not 1 <= a.responses <= 2000:
        p.error('検証用パッケージ、0より大きく120以下の分数、1〜2000のレス数を指定してください')
    d = AndroidDevice(a.serial, a.package, a.output)
    if a.package not in d.focus():
        raise RuntimeError('対象アプリ以外が前面です')
    pid = d.run('shell', 'pidof', a.package).strip()
    started = time.monotonic()
    samples = []

    def sample(cycle, phase):
        """PID継続を確認し、Androidの分類をJSヒープと混同せず保存する。"""
        current = d.run('shell', 'pidof', a.package).strip()
        if current != pid:
            raise RuntimeError(f'プロセスが変化しました: {pid} -> {current}')
        raw = d.run('shell', 'dumpsys', 'meminfo', a.package)
        label = f'{cycle:03d}-{phase}'
        (d.output / (label + '-memory.txt')).write_text(raw)
        row = {'cycle': cycle, 'phase': phase, 'seconds': time.monotonic() - started, 'pid': pid}
        row.update(parse_meminfo(raw))
        samples.append(row)
        (d.output / 'samples.json').write_text(json.dumps(samples, indent=2))
        print(json.dumps(row), flush=True)

    def open_thread():
        """毎回新しいIDの同じ検証データを通常の画面経路で開く。"""
        if a.package not in d.focus():
            raise RuntimeError('別アプリが前面のため計測を停止します')
        for _ in range(14):
            nodes = d.nodes()
            if d.tap('画面保護中', nodes, long=True):
                continue
            if any(n.get('content-desc') == '検証スレッドを開く' for n in nodes):
                expected = f'検証スレッドを開く（{a.responses}レス）'
                if not any(n.get('text') == expected for n in nodes):
                    raise RuntimeError('検証レス数が指定条件と違います: ' + expected)
                d.click('検証スレッドを開く')
                break
            d.scroll(nodes, down=False)
        else:
            raise RuntimeError('検証スレッドを開けません')
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            nodes = d.nodes()
            if any(n.get('text', '').startswith('レス表示検証：') for n in nodes):
                return nodes
            time.sleep(.25)
        raise RuntimeError('検証スレッドの表示を確認できません')

    completed = False
    cycle = 0
    (d.output / 'protocol.json').write_text(json.dumps({'epoch': time.time(), 'minutes': a.minutes, 'continuous_display': a.continuous_display, 'swipes_per_cycle': 16, 'responses': a.responses, 'serial': a.serial, 'package': a.package}))
    try:
        sample(0, 'initial')
        d.run('shell', 'dumpsys', 'gfxinfo', a.package, 'reset')
        cycle = 0
        while time.monotonic() - started < a.minutes * 60:
            cycle += 1
            nodes = open_thread()
            for _ in range(8):
                d.scroll(nodes, settle=False)
            sample(cycle, 'text')
            d.click('検索を開く')
            # 入力欄は直前の階層から特定し、同じ条件で画像・動画レスを抽出する。
            nodes = d.nodes()
            inputs = [n for n in nodes if n.get('class') == 'android.widget.EditText']
            if len(inputs) != 1:
                raise RuntimeError('検索入力欄を一意に特定できません')
            left, top, right, bottom = d.bounds(inputs[0])
            d.run('shell', 'input', 'tap', str((left + right) // 2), str((top + bottom) // 2))
            d.run('shell', 'input', 'text', 'RESPONSE-LAYOUT-TEST.INVALID')
            d.run('shell', 'input', 'keyevent', '4')
            time.sleep(1)
            nodes = d.nodes()
            if not any(n.get('text') == 'RESPONSE-LAYOUT-TEST.INVALID' for n in nodes):
                raise RuntimeError('検索語がIME等で変更されました')
            media = [n for n in nodes if n.get('content-desc') in ('imageを開く', 'videoを開く')]
            if not media:
                d.snapshot('missing-media')
                print([(n.get('text'), n.get('content-desc')) for n in nodes if n.get('text') or n.get('content-desc')], flush=True)
                raise RuntimeError('メディアが表示されていません')
            d.click(media[0].get('content-desc'))
            assert any(n.get('content-desc') == 'メディアビューアーを閉じる' for n in d.nodes())
            if cycle == 1:
                d.snapshot('001-viewer')
            sample(cycle, 'viewer')
            d.click('メディアビューアーを閉じる')
            d.click('検索を閉じる')
            d.click('末尾へ')
            nodes = d.nodes()
            for _ in range(8):
                d.scroll(nodes, down=False, settle=False)
            if cycle == 1 or cycle % 5 == 0:
                d.snapshot(f'{cycle:03d}-content')
            sample(cycle, 'active')
            d.click('前の画面に戻る')
            time.sleep(3)
            nodes = d.nodes()
            if any(n.get('text', '').startswith('レス表示検証：') for n in nodes):
                raise RuntimeError('スレッドを閉じられていません')
            sample(cycle, 'closed')
            if not a.continuous_display:
                d.protect()
            for kind, args in {'battery': ('dumpsys', 'battery'), 'cpu': ('dumpsys', 'cpuinfo')}.items():
                (d.output / f'{cycle:03d}-{kind}.txt').write_text(d.run('shell', *args))
        (d.output / 'frames.txt').write_text(d.run('shell', 'dumpsys', 'gfxinfo', a.package))
        completed = True
    finally:
        protected = False
        try:
            d.protect()
            protected = True
        finally:
            (d.output / 'result.json').write_text(json.dumps({'seconds': time.monotonic() - started, 'samples': len(samples), 'cycles': cycle, 'completed': completed, 'pid': pid, 'protected': protected}))


if __name__ == '__main__':
    main()
