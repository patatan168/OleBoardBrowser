"""保存済みのメモリ標本から集計JSON・CSV・Vegaグラフ仕様を作る。端末は操作しない。"""
import argparse
import csv
import json
from pathlib import Path
from memory_metrics import summarize_samples


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    rows = json.loads(args.input.read_text())
    summary = summarize_samples(rows)
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / 'summary.json').write_text(json.dumps(summary, indent=2))
    with (args.output / 'samples.csv').open('w', newline='') as file:
        writer = csv.DictWriter(file, lineterminator='\n', fieldnames=list(dict.fromkeys(key for row in rows for key in row)))
        writer.writeheader()
        writer.writerows(rows)
    values = [{'minutes': row['seconds'] / 60, 'mib': row['pss_kib'] / 1024, 'phase': row['phase']}
              for row in rows if row['phase'] != 'initial']
    phases = list(dict.fromkeys(row['phase'] for row in values))
    spec = {
        '$schema': 'https://vega.github.io/schema/vega/v6.json',
        'width': 850, 'height': 360, 'padding': 12, 'background': 'white',
        'config': {'axis': {'labelFontSize': 12, 'titleFontSize': 13}, 'legend': {'labelFontSize': 12}, 'title': {'fontSize': 16}},
        'title': 'Pixel 7: repeated thread and media browsing (process PSS)',
        'data': [{'name': 'samples', 'values': values}],
        'scales': [
            {'name': 'x', 'type': 'linear', 'domain': {'data': 'samples', 'field': 'minutes'}, 'range': 'width', 'zero': True},
            {'name': 'y', 'type': 'linear', 'domain': {'data': 'samples', 'field': 'mib'}, 'range': 'height', 'zero': False, 'nice': True},
            {'name': 'color', 'type': 'ordinal', 'domain': phases, 'range': ['#4682b4', '#cc7722', '#32936f', '#8a4da1']},
        ],
        'axes': [{'orient': 'bottom', 'scale': 'x', 'title': 'Elapsed minutes', 'grid': True},
                 {'orient': 'left', 'scale': 'y', 'title': 'PSS (MiB)', 'grid': True}],
        'legends': [{'stroke': 'color', 'title': 'Screen state', 'orient': 'bottom'}],
        'marks': [{
            'type': 'group', 'from': {'facet': {'name': 'series', 'data': 'samples', 'groupby': 'phase'}},
            'marks': [{'type': 'line', 'from': {'data': 'series'}, 'encode': {'enter': {
                'x': {'scale': 'x', 'field': 'minutes'}, 'y': {'scale': 'y', 'field': 'mib'},
                'stroke': {'scale': 'color', 'field': 'phase'}, 'strokeWidth': {'value': 1.5},
            }}}],
        }],
    }
    (args.output / 'memory.vg.json').write_text(json.dumps(spec, indent=2))
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    main()
