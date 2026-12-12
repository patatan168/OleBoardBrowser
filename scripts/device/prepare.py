"""Android SDKで画面階層取得ツールをビルドし、指定端末へ転送する。画面は操作しない。"""
import argparse
import os
import pathlib
import re
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--serial', required=True)
parser.add_argument('--output', required=True)
args = parser.parse_args()
root = pathlib.Path(__file__).resolve().parents[2]
versions = (root / 'node_modules/react-native/gradle/libs.versions.toml').read_text()
compile_sdk = re.search(r'compileSdk\s*=\s*"(.*?)"', versions).group(1)
build_tools = re.search(r'buildTools\s*=\s*"(.*?)"', versions).group(1)
sdk = pathlib.Path(os.environ.get('ANDROID_HOME', str(pathlib.Path.home() / 'Android/Sdk')))
out = pathlib.Path(args.output).resolve()
out.mkdir(parents=True, exist_ok=True)
subprocess.run(['javac', '-source', '8', '-target', '8', '-cp', str(sdk / f'platforms/android-{compile_sdk}/android.jar'), '-d', str(out), str(pathlib.Path(__file__).with_name('UiSnapshot.java'))], check=True)
subprocess.run([str(sdk / f'build-tools/{build_tools}/d8'), '--output', str(out), str(out / 'UiSnapshot.class')], check=True)
subprocess.run(['adb', '-s', args.serial, 'push', str(out / 'classes.dex'), '/data/local/tmp/ole-ui-snapshot.dex'], check=True)
