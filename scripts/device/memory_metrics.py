"""Androidのメモリ分類をそのまま読み取り、画面状態別の推移を要約する。"""
import re
import statistics


def parse_meminfo(text):
    """KiBとView数を抽出する。欠落は0にせず失敗させ、JSヒープとは解釈しない。"""
    result = {}
    for key, pattern in {
        'pss_kib': r'TOTAL PSS:\s+(\d+)',
        'rss_kib': r'TOTAL RSS:\s+(\d+)',
        'java_kib': r'Java Heap:\s+(\d+)',
        'native_kib': r'Native Heap:\s+(\d+)',
        'graphics_kib': r'Graphics:\s+(\d+)',
        'views': r'Views:\s+(\d+)',
    }.items():
        match = re.search(pattern, text)
        if not match:
            raise ValueError('meminfoに項目がありません: ' + key)
        result[key] = int(match.group(1))
    native = re.search(r'^\s*Native Heap\s+((?:\d+\s+){7}\d+)\s*$', text, re.MULTILINE)
    if native:
        values = list(map(int, native.group(1).split()))
        result.update(native_heap_size_kib=values[5], native_heap_alloc_kib=values[6], native_heap_free_kib=values[7])
    return result


def summarize_samples(samples):
    """PIDが同じ時系列だけを画面状態別に集計する。傾きはリーク判定ではない。"""
    if not samples or len({row['pid'] for row in samples}) != 1:
        raise ValueError('同一PIDの空でない標本が必要です')
    if any(a['seconds'] >= b['seconds'] for a, b in zip(samples, samples[1:])):
        raise ValueError('計測時刻は単調増加である必要があります')
    phases = {}
    for phase in dict.fromkeys(row['phase'] for row in samples):
        rows = [row for row in samples if row['phase'] == phase]
        values = [row['pss_kib'] for row in rows]
        tail = rows[len(rows) // 2:]
        mean_x = statistics.mean(row['seconds'] for row in tail)
        mean_y = statistics.mean(row['pss_kib'] for row in tail)
        variance = sum((row['seconds'] - mean_x) ** 2 for row in tail)
        slope = sum((row['seconds'] - mean_x) * (row['pss_kib'] - mean_y) for row in tail) / variance if variance else None
        phases[phase] = {
            'samples': len(rows), 'first_kib': values[0], 'last_kib': values[-1],
            'min_kib': min(values), 'max_kib': max(values),
            'last_half_median_kib': statistics.median(row['pss_kib'] for row in tail),
            'last_half_slope_kib_per_minute': slope * 60 if slope is not None else None,
            'last_views': rows[-1]['views'],
        }
    return {'pid': samples[0]['pid'], 'duration_seconds': samples[-1]['seconds'] - samples[0]['seconds'], 'phases': phases}
