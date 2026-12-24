"""Đối chiếu lõi C++ (metro.exe) với bản Python (evaluate.py) trên mọi cặp ga.

Với mỗi cặp ga có thứ tự, gọi metro.exe với node_id đầu tiên của ga đi và ga đến
(giống frontend), rồi so với evaluate.search:
- Chế độ 1, khởi hành 12:00 và 08:00: khớp nếu total_time lệch dưới 0,5 giây.
- Chế độ 2, khởi hành 12:00: khớp nếu số lần đổi tuyến bằng nhau (thời gian có thể khác khi
  có nhiều đường cùng số lần đổi tuyến và cùng số chặng, nên không so thời gian).

Chạy trong thư mục backend, sau khi đã biên dịch metro.exe:  python compare_cpp.py
"""
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor

import evaluate

HERE = os.path.dirname(os.path.abspath(__file__))
EXE = os.path.join(HERE, 'metro.exe')


def run_cpp(start_id, goal_id, mode, hhmm):
    """Gọi metro.exe (cwd = backend để nó tìm thấy metrolink.db) và trả về JSON đã phân tích."""
    out = subprocess.run([EXE, str(start_id), str(goal_id), str(mode), hhmm],
                         cwd=HERE, capture_output=True, text=True, encoding='utf-8', check=True).stdout
    return json.loads(out)  # stdout phải là đúng một đối tượng JSON, nếu không sẽ ném lỗi ở đây


def compare(graph, pairs, mode, hhmm):
    start_sec = evaluate.to_sec(hhmm)
    by_name = graph['by_name']

    def one(pair):
        a, b = pair
        py = evaluate.search(graph, a, b, start_sec, use_heuristic=True, mode=mode)
        cpp = run_cpp(by_name[a][0], by_name[b][0], mode, hhmm)
        if py['time'] is None or cpp['status'] != 'success':
            return py['time'] is None and cpp['status'] != 'success', pair, py['time'], cpp.get('total_time')
        if mode == 1:
            ok = abs(cpp['total_time'] - py['time']) < 0.5
            return ok, pair, py['time'], cpp['total_time']
        cpp_transfers = sum(step['is_transfer'] for step in cpp['path'])
        return cpp_transfers == py['transfers'], pair, py['transfers'], cpp_transfers

    # Mỗi lần gọi metro.exe mất vài chục ms (khởi động + đọc SQLite); chạy song song cho nhanh
    with ThreadPoolExecutor(max_workers=os.cpu_count()) as pool:
        results = list(pool.map(one, pairs))
    bad = [r for r in results if not r[0]]
    what = 'total_time' if mode == 1 else 'số lần đổi tuyến'
    print(f'Chế độ {mode}, {hhmm}: C++ khớp Python ({what}) {len(results) - len(bad)}/{len(results)} cặp')
    for _, (a, b), py, cpp in bad[:10]:
        print(f'   LỆCH {a} -> {b}: Python {py}, C++ {cpp}')
    return not bad


def main():
    graph = evaluate.load_graph(os.path.join(HERE, evaluate.DB_NAME))
    names = sorted(graph['by_name'])
    pairs = [(a, b) for a in names for b in names if a != b]
    ok = all([compare(graph, pairs, 1, '12:00'),
              compare(graph, pairs, 1, '08:00'),
              compare(graph, pairs, 2, '12:00')])
    raise SystemExit(0 if ok else 1)


if __name__ == '__main__':
    main()
