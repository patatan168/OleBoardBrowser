"""スクロール検証の各入力・取得時に前面を確認し、別アプリの画面を保護する。"""
from android_device import AndroidDevice


class ScrollDevice(AndroidDevice):
    """通常の端末照会はそのまま使い、画面に触れる操作だけを検証用アプリへ限定する。"""

    def require_foreground(self):
        """前面が変わった時は操作せず、現在のアプリを残して呼び出し元へ通知する。"""
        if self.package not in self.focus():
            raise RuntimeError('別アプリが前面になったため、入力・画面取得を停止しました')

    def run(self, *args):
        """入力の直前だけ前面を確認する。ビルド・ログ・ファイル転送のために画面は操作しない。"""
        if args[:2] == ('shell', 'input'):
            self.require_foreground()
        return super().run(*args)

    def nodes(self):
        """階層取得の前後で対象アプリを確認し、切替後の内容は返さない。"""
        self.require_foreground()
        nodes = super().nodes()
        self.require_foreground()
        return nodes

    def swipe_plan(self, plan):
        """検証画面を確認して、少なくとも4 MOVEを持つ高速入力列を送る。"""
        import json
        import os
        import subprocess
        self.require_foreground()
        local = self.output / 'gesture-plan.json'
        local.write_text(json.dumps(plan))
        remote = f'/data/local/tmp/ole-gesture-plan-{os.getpid()}.json'
        self.run('push', str(local), remote)
        try:
            self.require_foreground()
            result = subprocess.check_output(self.adb + ['shell', 'CLASSPATH=/data/local/tmp/ole-fast-scroll-input.dex', 'app_process', '/system/bin', 'FastScrollInput', self.package, remote], text=True, timeout=55)
            self.require_foreground()
            events = json.loads(result.strip().splitlines()[-1])
            if len(events) != len(plan) or any(event['moves'] < 4 for event in events):
                raise RuntimeError('実際の移動イベント数を確認できません')
            (self.output / 'gesture-events.json').write_text(json.dumps(events, indent=2))
            return events
        finally:
            self.run('shell', 'rm', '-f', remote)

    def snapshot(self, name):
        """対象アプリを確認して画像を取得し、取得中に切り替わった画像は保存しない。"""
        import json
        import subprocess

        nodes = self.nodes()
        temporary = self.output / ('.' + name + '-pending.png')
        self.require_foreground()
        try:
            with temporary.open('wb') as output:
                subprocess.run(self.adb + ['exec-out', 'screencap', '-p'], stdout=output, check=True, timeout=20)
            self.require_foreground()
            temporary.replace(self.output / (name + '.png'))
            (self.output / (name + '.json')).write_text(json.dumps([node.attrib for node in nodes], ensure_ascii=False, indent=2))
        finally:
            temporary.unlink(missing_ok=True)
        return nodes
