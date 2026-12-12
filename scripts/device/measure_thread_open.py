"""検証専用Releaseアプリの初回表示を同じ入力で測り、試行ごとに画面保護へ戻す。"""
import pathlib
import time
from android_device import create_device_argument_parser

from scroll_device import ScrollDevice
from thread_open_measurement import ThreadOpenMeasurement


def measure(args, trial):
    """操作・CPU区間・表示解除・安定後の画面を一つの試行として保存する。"""
    device = ScrollDevice(args.serial, args.package, pathlib.Path(args.output) / str(trial))
    if device.run('shell', 'getprop', 'debug.hwui.drawing_enabled').strip() in ('0', 'false'):
        raise RuntimeError('ATDのピクセル描画が無効です。描画を有効にしてアプリを再起動してください')
    with device.batch():
        measurement = ThreadOpenMeasurement(device, args.archive)
        time.sleep(2.5)
        metrics, _, cpu_ticks = measurement.capture(args.responses)
        measurement.write_result({'trial': trial, **metrics, 'cpuTicks': cpu_ticks})
        device.click('前の画面に戻る')
        if args.archive:
            device.click('DATアーカイブを閉じる')
    time.sleep(1.5)


def main():
    """端末・別パッケージ・保存先・試行数を明示して比較用の測定を開始する。"""
    parser = create_device_argument_parser(__doc__)
    parser.add_argument('--trials', type=int, default=8)
    parser.add_argument('--archive')
    parser.add_argument('--responses', type=int, default=4000)
    args = parser.parse_args()
    if not args.package.startswith('com.patatan168.oreboardbrowser.'):
        parser.error('通常アプリとは別の検証用パッケージを指定してください')
    for trial in range(args.trials):
        measure(args, trial)


if __name__ == '__main__':
    main()
