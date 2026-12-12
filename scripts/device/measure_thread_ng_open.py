"""大量NGを実際に適用したスレッド表示を測り、各試行で画面を保護する。"""
import json
import pathlib
import time
from android_device import create_device_argument_parser

from scroll_device import ScrollDevice
from thread_open_measurement import ThreadOpenMeasurement


def measure(args, trial):
    """マスク解除を最大25秒待ち、NG件数・座標安定・CPU・描画を同じ試行へ保存する。"""
    device = ScrollDevice(args.serial, args.package, pathlib.Path(args.output) / str(trial))
    if device.run('shell', 'getprop', 'debug.hwui.drawing_enabled').strip() in ('0', 'false'):
        raise RuntimeError('ピクセル描画が無効です')
    with device.batch():
        measurement = ThreadOpenMeasurement(device, args.archive)
        events = []
        while time.monotonic() - measurement.started < 25:
            events = measurement.events()
            if any(event['event'] == 'initial-overlay-hidden' for event in events):
                break
            time.sleep(.2)
        else:
            nodes = device.snapshot('timeout')
            (device.output / 'timeout.json').write_text(json.dumps({
                'timeoutSeconds': 25, 'responseCount': args.responses, 'ruleCount': args.rules,
                'visibleFixtureBody': any('NG計測レス' in node.get('text', '') for node in nodes),
                'trace': events,
            }))
            device.run('shell', 'am', 'force-stop', args.package)
            device.run('shell', 'am', 'start', '-W', '-n', args.package + '/com.patatan168.oreboardbrowser.MainActivity')
            device.tap('エラーを閉じる')
            raise RuntimeError('初回表示が25秒以内に完了しませんでした')
        time.sleep(3)
        quiet_samples = 0
        previous_ticks = measurement.cpu_ticks()
        while quiet_samples < 3 and time.monotonic() - measurement.started < 35:
            time.sleep(.3)
            current_ticks = measurement.cpu_ticks()
            quiet_samples = quiet_samples + 1 if (current_ticks - previous_ticks) / measurement.ticks_per_second <= .02 else 0
            previous_ticks = current_ticks
        if quiet_samples < 3:
            (device.output / 'timeout.json').write_text(json.dumps({'timeoutSeconds': 35, 'reason': 'NG後処理のCPUが静止しない'}))
            device.run('shell', 'am', 'force-stop', args.package)
            device.run('shell', 'am', 'start', '-W', '-n', args.package + '/com.patatan168.oreboardbrowser.MainActivity')
            device.tap('エラーを閉じる')
            raise RuntimeError('NG後処理が35秒以内に安定しませんでした')
        metrics, events, _ = measurement.capture(args.responses)
        models = [event for event in events if event['event'] == 'ng-model-build' and event['responseCount'] == args.responses]
        assert models and all(event['ruleCount'] == args.rules for event in models), models
        measurement.write_result({
            'trial': trial, **metrics, 'ruleCount': args.rules,
            'ngModelMs': sum(event['durationMs'] for event in models), 'ngModelCount': len(models),
            'ngModelFirstMs': models[0]['durationMs'],
        })
        device.click('前の画面に戻る')
        device.click('DATアーカイブを閉じる')
    time.sleep(1.5)


def main():
    """検証用パッケージと実際のNG件数を明示して、比較用の試行を実行する。"""
    parser = create_device_argument_parser(__doc__)
    parser.add_argument('--archive', required=True)
    parser.add_argument('--responses', required=True, type=int)
    parser.add_argument('--rules', required=True, type=int)
    parser.add_argument('--trials', type=int, default=8)
    args = parser.parse_args()
    if not args.package.startswith('com.patatan168.oreboardbrowser.'):
        parser.error('通常アプリとは別の検証用パッケージを指定してください')
    if not 1 <= args.rules <= 5000 or args.responses < 1 or args.trials < 1:
        parser.error('NG件数・レス数・試行数が不正です')
    for trial in range(args.trials):
        measure(args, trial)


if __name__ == '__main__':
    main()
