"""更新受信が有効な古い生成物を拒否し、同梱コードを使うAndroid Manifestを確認する。"""
import argparse
import pathlib
import sys
import xml.etree.ElementTree as ET

ANDROID = '{http://schemas.android.com/apk/res/android}'
PREFIX = 'expo.modules.updates.'
REMOTE_FIELDS = {'EXPO_UPDATE_URL', 'EXPO_RUNTIME_VERSION', 'UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY'}


def verify_standalone_manifest(contents):
    """無効指定だけを許可し、配信先・runtime・受信ヘッダーの残存や重複した有効指定を拒否する。"""
    application = ET.fromstring(contents).find('application')
    if application is None:
        raise ValueError('Android Manifestのapplicationを確認できません。')
    for item in application.findall('meta-data'):
        name = item.get(ANDROID + 'name', '')
        if not name.startswith(PREFIX):
            continue
        field = name.removeprefix(PREFIX)
        if field in REMOTE_FIELDS or (field == 'ENABLED' and item.get(ANDROID + 'value') != 'false'):
            raise ValueError('廃止済みの更新設定が残っています。通常ビルドから生成し直してください。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', help='Manifestファイル、または標準入力を使う-')
    args = parser.parse_args()
    contents = sys.stdin.read() if args.manifest == '-' else pathlib.Path(args.manifest).read_text()
    try:
        verify_standalone_manifest(contents)
    except (ValueError, ET.ParseError) as reason:
        raise SystemExit(str(reason)) from reason
