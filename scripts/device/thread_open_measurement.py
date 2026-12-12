"""通常・NG適用時のスレッド表示計測で、入力と観測区間を揃える。"""
import json
import time


def select_fixture(device, archive):
    """実際の階層から有効な入口を選び、タップは計測開始後へ残す。"""
    if archive:
        device.open_menu()
        device.click('DATアーカイブ')
        label = archive
    else:
        device.run('shell', 'input', 'keyevent', '4')
        time.sleep(.5)
        label = '通常文章4000レスの高速スクロール検証'
    for _ in range(16):
        nodes = device.nodes()
        target = next((node for node in nodes
                       if (node.get('content-desc') == label or node.get('text') == label)
                       and node.get('enabled') == 'true'
                       and 180 < device.bounds(node)[1] < device.bounds(node)[3] < device.height - 180), None)
        if target is not None:
            return label, target
        device.scroll(nodes, down=False)
    raise RuntimeError('検証スレッドの入口が見つかりません')


def read_trace(device):
    """強制計測を有効にしたAPKが保存したイベントを読む。"""
    contents = device.run('shell', 'cat', f'/data/user/0/{device.package}/cache/thread-layout-trace.jsonl')
    return [json.loads(line) for line in contents.splitlines() if line.strip()]


class ThreadOpenMeasurement:
    """同一プロセスのCPU計測と、タップ後の初回表示トレースを管理する。"""

    def __init__(self, device, archive):
        """検証スレッドへのタップを送り、直前のCPUと時刻を保存する。"""
        self.device = device
        label, target = select_fixture(device, archive)
        self.cutoff = max((event['epochMs'] for event in read_trace(device)), default=0)
        self.pid = device.run('shell', 'pidof', device.package).strip()
        self.ticks_per_second = int(device.run('shell', 'getconf', 'CLK_TCK').strip())
        (device.output / 'target.json').write_text(json.dumps(target.attrib, ensure_ascii=False, indent=2))
        device.run('shell', 'dumpsys', 'gfxinfo', device.package, 'reset')
        self.before = self.cpu_ticks()
        self.started = time.monotonic()
        self.input_epoch_ms = int(device.run('shell', 'date', '+%s%3N').strip())
        if not device.tap(label, [target]):
            raise RuntimeError('計測対象のスレッドをタップできません')

    def cpu_ticks(self):
        """Linuxの/procから、アプリのユーザーCPU時間とカーネルCPU時間を読む。"""
        stat = self.device.run('shell', 'cat', f'/proc/{self.pid}/stat').rsplit(')', 1)[1].split()
        return int(stat[11]) + int(stat[12])

    def events(self):
        """前の試行のトレースを除き、現在の試行で増えたイベントを返す。"""
        return [event for event in read_trace(self.device) if event['epochMs'] > self.cutoff]

    def capture(self, expected_responses):
        """CPU区間を閉じ、安定確認用の画面と初回表示の時刻を保存する。"""
        after = self.cpu_ticks()
        sample_seconds = time.monotonic() - self.started
        first = self.device.snapshot('ready')
        time.sleep(1)
        second = self.device.snapshot('settled')
        events = self.events()
        (self.device.output / 'trace.json').write_text(json.dumps(events, indent=2))
        load = next(event for event in events if event['event'] == 'thread-load-start')
        hidden = next(event for event in events if event['event'] == 'initial-overlay-hidden')
        render = next(event for event in events if event['event'] == 'thread-screen-render-start')
        if hidden['responseCount'] != expected_responses:
            raise RuntimeError(f"計測対象のレス数が異なります: {hidden['responseCount']} / {expected_responses}")
        if self.device.run('shell', 'pidof', self.device.package).strip() != self.pid:
            raise RuntimeError('計測の途中でアプリのプロセスが変わりました')
        ticks = after - self.before
        metrics = {
            'responseCount': hidden['responseCount'],
            'loadMs': hidden['monotonicMs'] - load['monotonicMs'],
            'renderToVisibleMs': hidden['monotonicMs'] - render['monotonicMs'],
            'inputToVisibleMs': hidden['epochMs'] - self.input_epoch_ms,
            'cpuMs': ticks * 1000 / self.ticks_per_second,
            'cpuSampleSeconds': sample_seconds,
            'spinnerLayoutCount': sum(event['event'] == 'initial-spinner-layout' for event in events),
            'stableNodes': [(node.get('text'), node.get('bounds')) for node in first] ==
                           [(node.get('text'), node.get('bounds')) for node in second],
        }
        return metrics, events, ticks

    def write_result(self, result):
        """試行の集計・描画フレーム・メモリを既存のファイル名で出力する。"""
        device = self.device
        (device.output / 'frames.txt').write_text(device.run('shell', 'dumpsys', 'gfxinfo', device.package, 'framestats'))
        (device.output / 'memory.txt').write_text(device.run('shell', 'dumpsys', 'meminfo', device.package))
        (device.output / 'result.json').write_text(json.dumps(result, indent=2))
        print(json.dumps(result), flush=True)
