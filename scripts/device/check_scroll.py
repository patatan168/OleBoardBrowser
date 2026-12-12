"""開発者設定の同じ検証条件で、往復スクロールと停止後の本文を記録する。"""
import subprocess
import time
from android_device import AndroidDevice, create_device_argument_parser

p = create_device_argument_parser(__doc__)
args = p.parse_args()
if not args.package.startswith('com.patatan168.oreboardbrowser.'):
    raise SystemExit('検証用パッケージを指定してください。')
d = AndroidDevice(args.serial, args.package, args.output)
with d.batch():
    d.open_response_layout_fixture()
    time.sleep(1)
    nodes = d.snapshot('start')
    assert any(n.get('text', '').startswith('レス表示検証：') for n in nodes), '検証スレッドが開いていません'
    def memory(label):
        (d.output / (label + '-memory.txt')).write_text(d.run('shell', 'dumpsys', 'meminfo', d.package))
    memory('start')
    d.run('shell', 'dumpsys', 'gfxinfo', d.package, 'reset')
    path = '/sdcard/ole-debt-scroll.mp4'
    recording = subprocess.Popen(d.adb + ['shell', 'screenrecord', '--time-limit', '15', path], stdout=subprocess.DEVNULL)
    try:
        # 各往復の停止位置と、同じ本文が再表示されることを記録する。
        for cycle in range(3):
            for down in [True, True, False, False]:
                d.scroll(nodes, down=down, settle=False)
                time.sleep(.25)
            memory('cycle-' + str(cycle + 1))
        stopped = d.snapshot('stopped')
        assert any(n.get('text', '').startswith('レス表示検証：') for n in stopped), 'スレッドを離れています'
        assert any('本文' in n.get('text', '') for n in stopped), '停止後の本文が見つかりません'
        (d.output / 'frames.txt').write_text(d.run('shell', 'dumpsys', 'gfxinfo', d.package))
    finally:
        recording.wait(timeout=20)
        d.run('pull', path, str(d.output / 'scroll.mp4'))
print('SCROLL RETURN PASS')
