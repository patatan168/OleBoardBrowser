"""明示したAndroid端末だけを操作し、操作バッチ終了時に画面保護へ戻す。"""
import argparse
import contextlib
import json
import pathlib
import re
import subprocess
import time
import xml.etree.ElementTree as ET


def create_device_argument_parser(description):
    """端末シリアル、対象パッケージ名、記録先を必須にする。対象パッケージの制限は各検証で確認する。"""
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument('--serial', required=True)
    parser.add_argument('--package', required=True)
    parser.add_argument('--output', required=True)
    return parser


class AndroidDevice:
    def __init__(self, serial, package, output):
        self.adb = ['adb', '-s', serial]
        self.package = package
        self.output = pathlib.Path(output)
        self.output.mkdir(parents=True, exist_ok=True)
        sizes = re.findall(r'(\d+)x(\d+)', self.run('shell', 'wm', 'size'))
        self.width, self.height = map(int, sizes[-1])

    def run(self, *args):
        return subprocess.check_output(self.adb + list(args), text=True, timeout=20)

    def focus(self):
        return '\n'.join(line for line in self.run('shell', 'dumpsys', 'window').splitlines() if 'mCurrentFocus' in line)

    def nodes(self):
        xml = self.run('shell', 'CLASSPATH=/data/local/tmp/ole-ui-snapshot.dex', 'app_process', '/system/bin', 'UiSnapshot')
        return list(ET.fromstring(xml).iter('node'))

    @staticmethod
    def bounds(node):
        return list(map(int, re.findall(r'-?\d+', node.get('bounds'))))

    def tap(self, label, nodes=None, long=False):
        nodes = self.nodes() if nodes is None else nodes
        targets = [n for n in nodes if n.get('content-desc') == label] or [n for n in nodes if n.get('text') == label]
        targets = [n for n in targets if n.get('enabled') != 'false' and self.bounds(n)[2] > self.bounds(n)[0] and self.bounds(n)[3] > self.bounds(n)[1]]
        if not targets:
            return False
        targets = [n for n in targets if 0 < (self.bounds(n)[0] + self.bounds(n)[2]) // 2 < self.width and 0 < (self.bounds(n)[1] + self.bounds(n)[3]) // 2 < self.height]
        if not targets:
            return False
        left, top, right, bottom = self.bounds(targets[0])
        x, y = str((left + right) // 2), str((top + bottom) // 2)
        if long:
            self.run('shell', 'input', 'swipe', x, y, x, y, '650')
        else:
            self.run('shell', 'input', 'tap', x, y)
        time.sleep(.3)
        return True

    def click(self, label, long=False):
        if not self.tap(label, long=long):
            raise RuntimeError('操作対象が見つかりません: ' + label)

    def scroll(self, nodes=None, down=True, settle=True):
        nodes = self.nodes() if nodes is None else nodes
        targets = [self.bounds(n) for n in nodes if n.get('scrollable') == 'true']
        if not targets:
            raise RuntimeError('スクロール領域が見つかりません')
        left, top, right, bottom = max(targets, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
        x = str((left + right) // 2)
        low, high = str(int(top + (bottom - top) * .25)), str(int(top + (bottom - top) * .8))
        self.run('shell', 'input', 'swipe', x, high if down else low, x, low if down else high, '250')
        if settle:
            time.sleep(.8)

    def snapshot(self, name):
        nodes = self.nodes()
        (self.output / (name + '.json')).write_text(json.dumps([n.attrib for n in nodes], ensure_ascii=False, indent=2))
        with (self.output / (name + '.png')).open('wb') as image:
            subprocess.run(self.adb + ['exec-out', 'screencap', '-p'], stdout=image, check=True, timeout=20)
        return nodes

    def protect(self):
        if self.package not in self.focus():
            raise RuntimeError('別アプリが前面のため操作を停止しました。画面保護は未確認です。')
        for _ in range(20):
            nodes = self.nodes()
            if any(n.get('content-desc') == '画面保護中' for n in nodes):
                self.snapshot('protected')
                return
            if self.tap('検証待機画面を開く', nodes):
                continue
            if self.tap('アップロード履歴を閉じる', nodes) or self.tap('メモ帳を閉じる', nodes):
                continue
            if any(n.get('text') == '開発者モード' and self.bounds(n)[1] < 300 for n in nodes):
                self.scroll(nodes)
                continue
            for label in ['検索語を消去', '設定カテゴリーへ戻る', 'メニューを開く', '設定, ›', '開発者モード']:
                if self.tap(label, nodes):
                    break
            else:
                if any(n.get('text') == '設定' for n in nodes):
                    self.scroll(nodes)
                else:
                    self.run('shell', 'input', 'keyevent', '4')
        raise RuntimeError('画面保護へ戻れませんでした')

    @contextlib.contextmanager
    def batch(self):
        if self.package not in self.focus():
            raise RuntimeError('対象アプリが前面ではありません。明示的に起動してから実行してください。')
        started = time.monotonic()
        try:
            yield self
        finally:
            self.protect()
            (self.output / 'last-batch.json').write_text(json.dumps({'seconds': time.monotonic() - started, 'protected': True}))

    def open_menu(self):
        for _ in range(8):
            nodes = self.nodes()
            if any(n.get('content-desc') == '画面保護中' for n in nodes):
                self.click('画面保護中', long=True)
                continue
            if self.tap('設定カテゴリーへ戻る', nodes) or self.tap('設定を閉じる', nodes):
                continue
            if any(n.get('content-desc') == 'アップロード履歴, ›' for n in nodes):
                return
            if self.tap('メニューを開く', nodes):
                continue
            raise RuntimeError('メニューへ戻れませんでした')

    def open_response_layout_fixture(self, label='検証スレッドを開く', attempts=8):
        """画面保護を解除し、開発者設定から指定のスレッドを開いて表示を確認する。"""
        nodes = self.nodes()
        if any(node.get('content-desc') == '画面保護中' for node in nodes):
            self.click('画面保護中', long=True)
        for _ in range(attempts):
            nodes = self.nodes()
            if any(node.get('text', '').startswith('レス表示検証：') for node in nodes):
                return
            if self.tap(label, nodes):
                time.sleep(1)
            else:
                self.scroll(nodes, down=False)
        raise RuntimeError('検証スレッドが開きません: ' + label)

    def fill(self, label, value, clear=False):
        self.click(label)
        time.sleep(.6)
        if clear:
            self.run('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END', *(['KEYCODE_DEL'] * 150))
        self.run('shell', 'input', 'text', value)
        self.run('shell', 'input', 'keyevent', '4')
        time.sleep(.4)
