"""計測後にバックグラウンドへ移し、同じPIDで復帰・再表示できるか確認する。"""
import json
import time
from android_device import AndroidDevice, create_device_argument_parser
from memory_metrics import parse_meminfo


def main():
    p = create_device_argument_parser(__doc__)
    a = p.parse_args()
    if not a.package.startswith('com.patatan168.oreboardbrowser.'):
        p.error('検証用パッケージを指定してください')
    d = AndroidDevice(a.serial, a.package, a.output)
    if a.package not in d.focus():
        raise RuntimeError('対象アプリが前面ではありません')
    pid = d.run('shell', 'pidof', a.package).strip()
    rows = []

    def capture(phase):
        """強制GCや再起動をせず、同じプロセスのメモリとCPUを記録する。"""
        if d.run('shell', 'pidof', a.package).strip() != pid:
            raise RuntimeError('PIDが変化したため復帰成功として扱いません')
        raw = d.run('shell', 'dumpsys', 'meminfo', a.package)
        (d.output / (phase + '-memory.txt')).write_text(raw)
        (d.output / (phase + '-cpu.txt')).write_text(d.run('shell', 'dumpsys', 'cpuinfo'))
        row = {'phase': phase, 'pid': pid, **parse_meminfo(raw)}
        rows.append(row)
        (d.output / 'samples.json').write_text(json.dumps(rows, indent=2))
        print(json.dumps(row), flush=True)

    d.protect()
    capture('protected-before')
    # この検証はアプリの再表示を含む端末操作が許可されている場合に実行する。
    try:
        d.run('shell', 'input', 'keyevent', 'KEYCODE_HOME')
        time.sleep(15)
        capture('background-15s')
    finally:
        d.run('shell', 'am', 'start', '-n', a.package + '/com.patatan168.oreboardbrowser.MainActivity')
        time.sleep(2)
        d.protect()
    time.sleep(15)
    capture('protected-resumed-15s')
    assert any(n.get('content-desc') == '画面保護中' for n in d.snapshot('resumed'))
    print('SAME PID BACKGROUND AND RESUME PASS', flush=True)


if __name__ == '__main__':
    main()
