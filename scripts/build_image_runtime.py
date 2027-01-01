"""画像判定専用の CPU 版 ONNX Runtime と同じタグの Java/JNI を一つの AAR にまとめる。"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import tomllib
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "modules/image-safety"
MODEL = MODULE / "android/src/main/assets/image-safety-xs.ort"
ABIS = {
    "arm64-v8a": "aarch64-linux-android",
    "x86_64": "x86_64-linux-android",
    "armeabi-v7a": "armv7a-linux-androideabi",
    "x86": "i686-linux-android",
}
API = 24
UPSTREAM = "===== Upstream ONNX Runtime license and notices =====\n"


def sha256(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def run(*args):
    subprocess.run(args, check=True)


def fetch_source(version, license_text, expected_hash):
    """版と配布用の告知を照合してから上流のスクリプトを実行する。"""
    url = f"https://codeload.github.com/microsoft/onnxruntime/tar.gz/refs/tags/v{version}"
    run("curl", "--fail", "--location", "--retry", "3", "--output", "src.tgz", url)
    if expected_hash and sha256(Path("src.tgz")) != expected_hash:
        raise ValueError("ONNX Runtime のソースが前回の同一タグと一致しません")
    with tarfile.open("src.tgz") as archive:
        archive.extractall(filter="data")
    Path(f"onnxruntime-{version}").rename("src")
    texts = [Path("src", name).read_text().rstrip() for name in ("LICENSE", "ThirdPartyNotices.txt")]
    if Path("src/VERSION_NUMBER").read_text().strip() != version or "\n\n".join(texts) != license_text.rstrip():
        raise ValueError("ONNX Runtime の版またはライセンスが一致しません")


def prepare():
    """配布用 ORT グラフと端末上の畳み込み最適化の双方に必要な演算を残す。"""
    run(sys.executable, "-m", "venv", "env")
    python = Path("env/bin/python").absolute()
    run(python, "-m", "pip", "install", "--only-binary=:all:", "cmake==3.31.10", "ninja==1.13.2",
        "onnx==1.24.0", "flatbuffers", "packaging")
    os.environ["PATH"] = str(python.parent) + os.pathsep + os.environ["PATH"]
    run(python, "src/tools/python/create_reduced_build_config.py", "--format", "ORT", MODEL, "ops.config")
    with open("ops.config", "a") as config:
        config.write("com.microsoft.nchwc;1;Conv,ReorderInput,ReorderOutput\n")
    java = Path("src/java/src/main")
    sources = sorted(p for folder in ("java", "android") for p in (java / folder).rglob("*.java"))
    run("javac", "--release", "8", "-d", "classes", "-h", "headers", *sources)


def build_native(abi, sdk, ndk):
    """公式の演算削減処理を使い、未使用の実行プロバイダーを組み込まない。"""
    help_text = subprocess.check_output(["python", "src/tools/ci_build/build.py", "--help"], text=True)
    telemetry = ["--no_telemetry"] if "--no_telemetry" in help_text else []
    run("python", "src/tools/ci_build/build.py", *telemetry, "--build_dir", Path(abi).absolute(),
        "--config", "MinSizeRel", "--android", "--android_sdk_path", sdk, "--android_ndk_path", ndk,
        "--android_abi", abi, "--android_api", str(API), "--skip_submodule_sync",
        "--cmake_generator", "Ninja", "--build_shared_lib", "--skip_tests", "--disable_ml_ops",
        "--include_ops_by_config", Path("ops.config").absolute(), "--parallel", str(min(10, os.cpu_count() or 1)),
        "--update", "--build", "--targets", "onnxruntime", "--cmake_extra_defines", "CMAKE_CXX_SCAN_FOR_MODULES=OFF")
    cache = Path(abi, "MinSizeRel/CMakeCache.txt").read_text()
    if "onnxruntime_USE_TELEMETRY:BOOL=OFF" not in cache:
        raise ValueError("テレメトリーの無効化を確認できません")


def link_jni(abi, ndk):
    """標準 AAR の JNI は NNAPI に依存するため、CPU 版に合わせてリンクし直す。"""
    tools = ndk / "toolchains/llvm/prebuilt/linux-x86_64/bin"
    build = Path(abi, "MinSizeRel")
    output = Path("out/jni", abi)
    output.mkdir(parents=True, exist_ok=True)
    run(tools / f"{ABIS[abi]}{API}-clang", "-std=c11", "-DNDEBUG", "-Os", "-fPIC", "-shared",
        "-Wl,-z,max-page-size=16384", "-Wl,-soname,libonnxruntime4j_jni.so", "-Wl,--no-undefined", "-s",
        "-Iheaders", "-Isrc/include/onnxruntime/core/session", "-Isrc/include",
        "-Isrc/orttraining/orttraining/training_api/include", f"-I{build}",
        *sorted(Path("src/java/src/main/native").glob("*.c")), f"-L{build}", "-lonnxruntime", "-llog",
        "-lm", "-o", output / "libonnxruntime4j_jni.so")
    shutil.copyfile(build / "libonnxruntime.so", output / "libonnxruntime.so")
    for lib in output.glob("*.so"):
        # AGP と同じ処理を先に適用し、APK・AAB とバイト単位で照合できるようにする。
        run(tools / "llvm-strip", "--strip-unneeded", lib)
        elf = subprocess.check_output([tools / "llvm-readelf", "-lW", lib], text=True)
        alignments = [int(row.split()[-1], 16) for row in elf.splitlines() if row.strip().startswith("LOAD ")]
        if not alignments or (abi in ("arm64-v8a", "x86_64") and min(alignments) < 16384):
            raise ValueError(f"ELF アラインメントが不正です {lib}")


def notices(version, ndk, upstream):
    """実際にビルドした Eigen のソースとパッチ、上流の一括告知で不足する表示を添える。"""
    source = f"https://github.com/microsoft/onnxruntime/blob/v{version}"
    dependencies = Path("src/cmake/deps.txt").read_text().splitlines()
    eigen = next(line.split(";")[1] for line in dependencies if line.startswith("eigen;"))
    recipe = Path("src/cmake/external/eigen.cmake").read_text()
    patches = re.findall(r"patches/eigen/[\w.-]+\.patch", recipe)
    if not eigen.startswith("https://") or len(patches) != recipe.count(" -p1 "):
        raise ValueError("Eigen の取得元とパッチを確認してください")
    parts = [
        f"Ole Board Browser — ONNX Runtime {version} (Android, CPU only)\n"
        "The operator registrations were reduced for the bundled image safety model.\n"
        f"Runtime source: https://github.com/microsoft/onnxruntime/archive/refs/tags/v{version}.zip\n"
        f"Build inputs: {source}/cmake/deps.txt\n"
        "Build script: scripts/build_image_runtime.py in the corresponding Ole Board Browser source release.",
        "Eigen source code (MPL 2.0, license below)\n" + eigen +
        f"\nApply the following upstream patches as specified in {source}/cmake/external/eigen.cmake\n" +
        "\n".join(f"https://raw.githubusercontent.com/microsoft/onnxruntime/v{version}/cmake/{p}" for p in patches),
    ]
    deps = Path("arm64-v8a/MinSizeRel/_deps")
    for title, folder in [("Java and JNI (MIT)", Path("src/java/src/main")),
                          ("KleidiAI (Apache-2.0)", deps / "kleidiai-src/kai")]:
        copyrights = set()
        for path in folder.rglob("*"):
            if path.suffix in {".c", ".h", ".java", ".S"}:
                copyrights.update(re.findall(r"Copyright (?:\(c\) )?\d{4}[^\n]*", path.read_text()))
        if not copyrights:
            raise ValueError(f"著作権表示が見つかりません {title}")
        parts.append(title + "\n" + "\n".join(sorted(copyrights)))
    normalized = " ".join(upstream.split())
    for path in sorted([*deps.glob("*-src/LICENSE*"), *deps.glob("eigen3-src/COPYING.*")]):
        if path.is_file() and path.name != "COPYING.README":
            text = path.read_text().strip()
            if " ".join(text.split()) not in normalized:
                parts.append(f"{path.parent.name.removesuffix('-src')} — {path.name}\n{text}")
    toolchain = (ndk / "NOTICE.toolchain").read_text()
    start = toolchain.index("The LLVM Project is under the Apache License v2.0 with LLVM Exceptions:")
    end = toolchain.index("Software from third parties included in the LLVM Project:", start)
    parts.append(f"Android NDK {ndk.name} — LLVM\n" + toolchain[start:end].rstrip())
    extra = "\n".join(line.rstrip() for line in "\n\n".join(parts).splitlines())
    return extra + "\n\n" + UPSTREAM + upstream


def package(version, ndk, license_text, target):
    """全 ABI とモデルの対応を記録し、全て揃った場合だけ配布ファイルを差し替える。"""
    operators = [line for line in Path("ops.config").read_text().splitlines() if line and not line.startswith("#")]
    metadata = dict(version=version, modelSha256=sha256(MODEL), sourceSha256=sha256(Path("src.tgz")),
                    ndk=ndk.name, operators=operators)
    run("jar", "--create", "--file", "classes.jar", "-C", "classes", ".")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as staging:
        path = Path(staging, target.name)
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as aar:
            aar.writestr("AndroidManifest.xml", f'<manifest xmlns:android="http://schemas.android.com/apk/res/android" '
                         f'package="ai.onnxruntime"><uses-sdk android:minSdkVersion="{API}"/></manifest>')
            aar.writestr("META-INF/image-runtime.json", json.dumps(metadata, indent=2))
            aar.writestr("META-INF/NOTICE.txt", license_text)
            aar.write("classes.jar")
            for abi in ABIS:
                for name in ("libonnxruntime.so", "libonnxruntime4j_jni.so"):
                    file = Path("jni", abi, name)
                    aar.write(Path("out", file), file)
        path.replace(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    coordinate = json.loads((ROOT / "plugins/androidLibraries.json").read_text())["onnxRuntime"]
    parser.add_argument("--version", default=coordinate.split(":")[2])
    version = parser.parse_args().version
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        parser.error("ONNX Runtime の版が不正です")
    sdk = Path(os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT") or Path.home() / "Android/Sdk").resolve()
    versions = tomllib.loads((ROOT / "node_modules/react-native/gradle/libs.versions.toml").read_text())["versions"]
    ndk = sdk / "ndk" / versions["ndkVersion"]
    if not (ndk / "toolchains/llvm/prebuilt/linux-x86_64").is_dir():
        parser.error(f"Linux x86_64 の Android NDK が必要です {ndk}")
    target = MODULE / f"runtime/onnxruntime-image-{version}.aar"
    expected_hash = None
    if target.exists():
        with zipfile.ZipFile(target) as aar:
            expected_hash = json.loads(aar.read("META-INF/image-runtime.json"))["sourceSha256"]
    license_path = ROOT / f"assets/licenses/onnxruntime-android-{version}.txt"
    license_text = license_path.read_text().split(UPSTREAM)[-1]
    with tempfile.TemporaryDirectory(prefix="ole-image-runtime-") as work:
        os.chdir(work)
        fetch_source(version, license_text, expected_hash)
        prepare()
        for abi in ABIS:
            build_native(abi, sdk, ndk)
            link_jni(abi, ndk)
        combined = notices(version, ndk, license_text)
        package(version, ndk, combined, target)
        license_path.write_text(combined)


if __name__ == "__main__":
    main()
