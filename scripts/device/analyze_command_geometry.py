"""移動命令を適用する直前のnative子Viewが、移動先の表示帯を覆うか照合する。"""
import argparse
import json
import pathlib


def first_gap(ranges, target, viewport):
    """ピクセル丸めの1px以内を許容し、移動先にある最初の未配置区間を返す。"""
    end = target + viewport
    covered = target
    for start, bottom in sorted(ranges):
        if bottom <= covered:
            continue
        if start > covered + 1:
            return [covered, min(start, end)]
        covered = max(covered, bottom)
        if covered >= end - 1:
            return None
    return [covered, end] if covered < end - 1 else None


def main():
    """未取得を0にせず、要求座標と実際の子Viewの配置範囲を保存する。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=pathlib.Path)
    args = parser.parse_args()
    records = []
    for line in (args.directory / 'command-native.log').read_text().splitlines():
        if '{' not in line:
            continue
        row = json.loads(line[line.index('{'):])
        row['epoch'] = float(line.split()[0])
        row['gap'] = first_gap(row['ranges'], row['targetPx'], row['viewportPx'])
        records.append(row)
    if not records:
        raise RuntimeError('native命令の幾何記録がありません')
    missing = [row for row in records if row['gap'] is not None]
    summary = {'commands': len(records), 'commandsWithoutFullNativeCoverage': len(missing), 'minimumChildCount': min(len(row['ranges']) for row in records), 'maximumChildCount': max(len(row['ranges']) for row in records), 'limitation': 'native子Viewの配置の照合。文字の完成や可視性は録画と別に確認する。'}
    (args.directory / 'command-geometry.json').write_text(json.dumps({'summary': summary, 'records': records}, indent=2))
    print(json.dumps(summary))
    for row in missing[:8]:
        print(json.dumps({key: row[key] for key in ['epoch', 'sequence', 'targetPx', 'beforePx', 'gap']}))


if __name__ == '__main__':
    main()
