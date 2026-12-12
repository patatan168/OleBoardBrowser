"""Androidのメモ帳・アップロード履歴検証に共通する入力と画面名。"""
from android_device import create_device_argument_parser


HISTORY_SCREEN_NAMES = {'upload': 'アップロード履歴', 'memo': 'メモ帳'}


def parse_history_fixture_args(description, actions=None):
    """検証版パッケージと検証項目専用の識別子を、端末へ接続する前に確認する。"""
    parser = create_device_argument_parser(description)
    parser.add_argument('--prefix', required=True)
    parser.add_argument('--kind', choices=HISTORY_SCREEN_NAMES, required=True)
    if actions is not None:
        parser.add_argument('--action', choices=actions, required=True)
    args = parser.parse_args()
    if not args.package.startswith('com.patatan168.oreboardbrowser.'):
        parser.error('検証用パッケージを指定してください。')
    if not args.prefix.isascii() or not args.prefix.replace('_', '').isalnum():
        parser.error('検証データの識別子は英数字と_だけで指定してください。')
    return args
