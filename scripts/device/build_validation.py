"""通常ビルドで検証済みのAndroidキャッシュから、同梱コードを使う別パッケージを生成する。"""
import argparse
import fcntl
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
from standalone_manifest import verify_standalone_manifest

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--package', required=True)
parser.add_argument('--output', required=True)
args = parser.parse_args()
root = pathlib.Path(__file__).resolve().parents[2]
config = json.loads((root / 'app.json').read_text())['expo']
base_package = config['android']['package']
if not re.fullmatch(re.escape(base_package) + r'\.[a-z][a-z0-9]*', args.package):
    raise SystemExit('検証用IDは本体のIDに英小文字の接尾辞を付けてください。')
cache = root / '.expo/android-release-build-cache/working/build'
out = pathlib.Path(args.output).resolve()
out.parent.mkdir(parents=True, exist_ok=True)


def verify_sources():
    """開始時と完了時に、ビルド対象が現在の実行コードと一致することを確かめる。"""
    for directory in ['src', 'modules', 'plugins']:
        for source in (root / directory).rglob('*'):
            if source.is_file() and ".test." not in source.name and not any(part in ['build', '.gradle', '.cxx', '__pycache__'] for part in source.relative_to(root / directory).parts):
                target = cache / source.relative_to(root)
                if not target.exists() or source.read_bytes() != target.read_bytes():
                    raise SystemExit('通常ビルド後にソースが変化しています。通常ビルドからやり直してください。')


with (root / '.expo/android-release-build-cache/build.lock').open('w') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    verify_sources()
    gradle = cache / 'android/app/build.gradle'
    manifest = cache / 'android/app/src/main/AndroidManifest.xml'
    originals = {path: path.read_text() for path in [gradle, manifest]}
    original_id = f"applicationId '{base_package}'"
    if originals[gradle].count(original_id) != 1:
        raise SystemExit('生成済みプロジェクトのapplicationIdが本体と一致しません。')
    try:
        verify_standalone_manifest(originals[manifest])
    except ValueError as reason:
        raise SystemExit(str(reason)) from reason
    try:
        gradle.write_text(originals[gradle].replace(original_id, f"applicationId '{args.package}'"))
        validation_manifest = originals[manifest]
        # 計測フラグがrun-as用に付けた属性は、Release性能を測る専用APKでは無効にする。
        validation_manifest = validation_manifest.replace('android:debuggable="true"', 'android:debuggable="false"')
        manifest.write_text(validation_manifest)
        env = dict(os.environ, NODE_ENV='production', EAS_BUILD_WORKINGDIR=str(cache))
        env.setdefault('ANDROID_HOME', str(pathlib.Path.home() / 'Android/Sdk'))
        env.setdefault('GRADLE_OPTS', '-Dorg.gradle.jvmargs="-Xmx4096m -XX:MaxMetaspaceSize=2048m"')
        # 計測用の環境変数だけを変えても、前回のJSバンドルを再利用しない。
        subprocess.run(['./gradlew', ':app:createBundleReleaseJsAndAssets', '--rerun', ':app:assembleRelease', '--build-cache', '--no-daemon', '--max-workers=2'], cwd=cache / 'android', env=env, check=True)
        verify_sources()
        shutil.copy2(cache / 'android/app/build/outputs/apk/release/app-release.apk', out)
        build_tools_version = re.search(r'buildTools\s*=\s*"(.*?)"', (root / 'node_modules/react-native/gradle/libs.versions.toml').read_text()).group(1)
        aapt = pathlib.Path(env['ANDROID_HOME']) / 'build-tools' / build_tools_version / 'aapt'
        badging = subprocess.check_output([str(aapt), 'dump', 'badging', str(out)], text=True)
        if 'application-debuggable' in badging:
            raise SystemExit('検証APKがdebuggable=trueのため、性能測定を停止しました。')
        files = sorted(p for p in (cache / 'src').rglob('*') if p.is_file() and '.test.' not in p.name)
        digest = hashlib.sha256()
        for path in files:
            digest.update(str(path.relative_to(cache)).encode())
            digest.update(hashlib.sha256(path.read_bytes()).digest())
        metadata = {
            'package': args.package, 'version': config['version'],
            'gitHead': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
            'gitDirty': bool(subprocess.check_output(['git', 'status', '--porcelain'], cwd=root, text=True)),
            'sourceSha256': digest.hexdigest(),
            'apkSha256': hashlib.sha256(out.read_bytes()).hexdigest(),
            'nativeInputSha256': (root / '.expo/android-release-build-cache/native-input.sha256').read_text().strip(),
            'updatesEnabled': False,
            'debuggable': False,
        }
        out.with_suffix('.json').write_text(json.dumps(metadata, indent=2) + '\n')
    finally:
        for path, contents in originals.items():
            path.write_text(contents)
