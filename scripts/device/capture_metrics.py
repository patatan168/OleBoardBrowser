"""画面を操作せず、指定プロセスのメモリ・描画統計を比較用に保存する。"""
import json
import pathlib
import subprocess
import time
from android_device import create_device_argument_parser

parser = create_device_argument_parser(__doc__)
parser.add_argument('--label', required=True)
args = parser.parse_args()
if not args.label.replace('-', '').replace('_', '').isalnum():
    raise SystemExit('labelは英数字、-、_で指定してください。')
out = pathlib.Path(args.output)
out.mkdir(parents=True, exist_ok=True)
adb = ['adb', '-s', args.serial]
for name, cmd in {
    'memory': ['shell', 'dumpsys', 'meminfo', args.package],
    'frames': ['shell', 'dumpsys', 'gfxinfo', args.package],
    'pid': ['shell', 'pidof', args.package],
}.items():
    result = subprocess.run(adb + cmd, capture_output=True, text=True, timeout=20, check=True)
    (out / (args.label + '-' + name + '.txt')).write_text(result.stdout)
(out / (args.label + '.json')).write_text(json.dumps({'time': time.time(), 'serial': args.serial, 'package': args.package}))
