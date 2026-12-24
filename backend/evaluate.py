"""Bản Python của lõi tìm đường và công cụ đánh giá A* so với Dijkstra.

File này làm hai việc:
1. Là "bản chuẩn" của thuật toán: main.cpp cài đặt y hệt logic ở đây, và compare_cpp.py
   import các hàm trong file này để kiểm tra bản C++ cho cùng kết quả.
2. Khi chạy trực tiếp, chạy A* và Dijkstra (A* với h = 0) trên mọi cặp ga có thứ tự
   và in số liệu cho báo cáo: tính tối ưu, số nút mở rộng, thời gian hành trình...

Chạy trong thư mục backend:
    python evaluate.py          # vận tốc heuristic mặc định 20 m/s (giống main.cpp)
    python evaluate.py 15       # thử vận tốc khác (không được nhỏ hơn vận tốc thật lớn nhất)

Mô hình đồ thị (giống main.cpp):
- Nút = một cặp (ga, tuyến). Ga có 3 tuyến đi qua thì có 3 nút cùng tên, cùng tọa độ.
- Cạnh chạy tàu u -> v: trọng số = trung vị thời gian chạy (giây), lấy từ bảng Ket_Noi.
- Cạnh đổi tuyến: giữa mọi cặp nút khác nhau cùng tên ga, trọng số TRANSFER_TIME giây.
- Chi phí phụ thuộc thời gian: khi rời một nút lúc t (giây trong ngày) nằm trong một khung
  giờ cao điểm, cạnh chạy tàu bị nhân hệ số lưu lượng, cạnh đổi tuyến cộng thêm giây chờ.
"""
import heapq
import math
import sqlite3
import statistics
import sys
import time

DB_NAME = 'metrolink.db'
TRANSFER_TIME = 300.0     # giây chờ chuyến sau khi đổi tuyến, giống main.cpp
TRANSFER_PENALTY = 10000.0  # chế độ 2: phạt mỗi lần đổi tuyến, lớn hơn mọi số chặng có thể có
EARTH_RADIUS = 6371000.0  # mét
DEFAULT_SPEED = 20.0      # m/s, vận tốc giả định của heuristic, giống main.cpp
INF = float('inf')


def to_sec(hhmm):
    """'07:30' -> 27000 (giây tính từ nửa đêm)."""
    return int(hhmm[:2]) * 3600 + int(hhmm[3:5]) * 60


def load_graph(db_path=DB_NAME):
    """Đọc SQLite và trả về đồ thị dạng dict.

    Dùng đúng các câu truy vấn của main.cpp để hai bản luôn nhìn thấy cùng một đồ thị:
    - Tram: chỉ nút có status = 1 (trang Admin đóng ga bằng cách đặt status = 0).
    - Ket_Noi: gộp theo (u, v), lấy MIN(travel_time); chỉ giữ cạnh có cả hai đầu đang mở.
    """
    conn = sqlite3.connect(db_path)
    # nodes: node_id -> (tên ga, vĩ độ, kinh độ)
    nodes = {nid: (name, lat, lon) for nid, name, lat, lon in
             conn.execute('SELECT node_id, stop_name, stop_lat, stop_lon FROM Tram WHERE status = 1')}
    # adj: node_id -> danh sách (nút đến, trọng số giây, có phải cạnh đổi tuyến không)
    adj = {nid: [] for nid in nodes}
    for u, v, w in conn.execute('SELECT u, v, MIN(travel_time) FROM Ket_Noi GROUP BY u, v'):
        if u in nodes and v in nodes:
            adj[u].append((v, w, False))
    # peaks: danh sách (giây bắt đầu, giây kết thúc, hệ số lưu lượng, giây chờ thêm khi đổi tuyến)
    peaks = [(to_sec(a), to_sec(b), mult, wait) for a, b, mult, wait in conn.execute(
        'SELECT gio_bat_dau, gio_ket_thuc, he_so_luu_luong, thoi_gian_cho_tau FROM KhungGioCaoDiem')]
    conn.close()

    # by_name: tên ga -> mọi node_id của ga đó (mỗi tuyến một nút)
    by_name = {}
    for nid, (name, _, _) in nodes.items():
        by_name.setdefault(name, []).append(nid)
    # Cạnh đổi tuyến: nối mọi cặp nút khác nhau của cùng một ga, theo cả hai chiều
    for same_station in by_name.values():
        for u in same_station:
            for v in same_station:
                if u != v:
                    adj[u].append((v, TRANSFER_TIME, True))
    return {'nodes': nodes, 'adj': adj, 'by_name': by_name, 'peaks': peaks}


def haversine(graph, u, v):
    """Khoảng cách đường thẳng trên mặt cầu (mét) giữa hai nút."""
    lat1, lon1 = map(math.radians, graph['nodes'][u][1:])
    lat2, lon2 = map(math.radians, graph['nodes'][v][1:])
    a = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return EARTH_RADIUS * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def peak_at(graph, second_of_day):
    """(hệ số lưu lượng, giây chờ thêm) của khung giờ đầu tiên chứa thời điểm này; ngoài mọi khung -> (1, 0)."""
    for start, end, mult, wait in graph['peaks']:
        if start <= second_of_day <= end:
            return mult, wait
    return 1.0, 0.0


def search(graph, start_name, goal_name, start_sec, use_heuristic=True, mode=1, max_speed=DEFAULT_SPEED):
    """Tìm đường từ ga start_name tới ga goal_name, khởi hành lúc start_sec (giây trong ngày).

    mode 1: tối thiểu tổng thời gian (giây).
    mode 2: tối thiểu số lần đổi tuyến trước, rồi tới số chặng (mỗi lần đổi tuyến phạt 10.000).
            Heuristic tính bằng giây nên không chấp nhận được với chi phí này -> chế độ 2 luôn dùng h = 0.

    Trả về dict: time (tổng thời gian thật, giây), transfers (số lần đổi tuyến),
    expanded (số nút đã mở rộng), path (danh sách node_id). Không tới được thì time = None.
    """
    nodes, adj, by_name = graph['nodes'], graph['adj'], graph['by_name']
    if start_name not in by_name or goal_name not in by_name:
        return {'time': None, 'transfers': None, 'expanded': 0, 'path': []}
    goal = by_name[goal_name][0]  # mọi nút của ga đích cùng tọa độ, lấy nút nào cũng được

    if use_heuristic and mode == 1:
        # h(n) = thời gian đi đường thẳng tới ga đích với vận tốc max_speed: không bao giờ lớn hơn
        # thời gian thật nếu không chuyến tàu nào nhanh hơn max_speed -> A* vẫn tối ưu
        def h(n):
            return haversine(graph, n, goal) / max_speed
    else:
        def h(n):
            return 0.0

    # Nhiều nguồn: hành khách lên được bất kỳ tuyến nào tại ga đi mà không mất 300 giây đổi tuyến,
    # nên mọi nút của ga đi đều có g = 0
    g = {n: 0.0 for n in by_name[start_name]}         # chi phí tốt nhất đã biết (theo chế độ)
    t = {n: 0.0 for n in by_name[start_name]}         # thời gian thật (giây) theo đường tốt nhất đó
    transfers = {n: 0 for n in by_name[start_name]}   # số lần đổi tuyến theo đường tốt nhất đó
    came_from = {}                                    # nút trước trên đường tốt nhất
    heap = [(h(n), 0.0, n) for n in by_name[start_name]]  # phần tử: (f = g + h, g, nút)
    heapq.heapify(heap)
    expanded = 0

    while heap:
        _, cur_g, u = heapq.heappop(heap)
        # Kiểm tra đích lúc LẤY RA (không phải lúc đẩy vào): lúc này chi phí tới u đã chốt
        if nodes[u][0] == goal_name:
            path = [u]
            while path[-1] in came_from:  # dừng ở nút không có came_from = nút xuất phát thật sự
                path.append(came_from[path[-1]])
            return {'time': t[u], 'transfers': transfers[u], 'expanded': expanded, 'path': path[::-1]}
        # Phần tử lỗi thời: heapq không sửa được ưu tiên nên đường rẻ hơn được đẩy thành phần tử mới;
        # phần tử cũ (g lớn hơn) phải bỏ qua. So theo g, không theo f.
        if cur_g > g[u]:
            continue
        expanded += 1
        # Hệ số tra theo thời điểm hành khách TỚI nút u, không theo giờ khởi hành
        mult, wait = peak_at(graph, (start_sec + int(t[u])) % 86400)
        for v, w, is_transfer in adj[u]:
            seconds = w * mult + (wait if is_transfer else 0.0)  # thời gian thật của cạnh
            if mode == 2:
                cost = TRANSFER_PENALTY + wait if is_transfer else 1.0 * mult
            else:
                cost = seconds
            if cur_g + cost < g.get(v, INF):
                g[v] = cur_g + cost
                t[v] = t[u] + seconds
                transfers[v] = transfers[u] + (1 if is_transfer else 0)
                came_from[v] = u
                heapq.heappush(heap, (g[v] + h(v), g[v], v))
    return {'time': None, 'transfers': None, 'expanded': expanded, 'path': []}


def max_straight_speed(graph):
    """Vận tốc đường thẳng lớn nhất trên mọi cạnh chạy tàu: (m/s, tên ga đầu, tên ga cuối).

    Heuristic chỉ chấp nhận được khi max_speed >= giá trị này.
    """
    return max((haversine(graph, u, v) / w, graph['nodes'][u][0], graph['nodes'][v][0])
               for u, edges in graph['adj'].items() for v, w, is_transfer in edges if not is_transfer)


def self_check(graph):
    """Kiểm tra nhanh vài tính chất phải luôn đúng; dừng chương trình nếu sai."""
    name = next(iter(graph['by_name']))
    same = search(graph, name, name, 12 * 3600)
    assert same['time'] == 0 and len(same['path']) == 1, 'Ga đi trùng ga đến phải mất 0 giây'
    assert search(graph, name, 'Không có ga này', 0)['time'] is None
    assert peak_at(graph, -1) == (1.0, 0.0)


def main():
    max_speed = float(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SPEED
    graph = load_graph()
    self_check(graph)
    names = sorted(graph['by_name'])
    pairs = [(a, b) for a in names for b in names if a != b]
    adj = graph['adj']
    print(f'Đồ thị: {len(graph["nodes"])} nút, {len(names)} ga, '
          f'{sum(1 for e in adj.values() for x in e if not x[2])} cạnh chạy tàu, '
          f'{sum(1 for e in adj.values() for x in e if x[2])} cạnh đổi tuyến | {len(pairs)} cặp ga')
    speed, a, b = max_straight_speed(graph)
    print(f'Vận tốc đường thẳng lớn nhất: {speed:.2f} m/s ({a} -> {b}); heuristic dùng {max_speed} m/s'
          + ('' if max_speed >= speed else '  <-- NHỎ HƠN vận tốc thật, A* có thể không tối ưu!'))

    for label, start_sec in [('12:00 (thấp điểm)', 12 * 3600), ('08:00 (cao điểm)', 8 * 3600)]:
        runs, elapsed = {}, {}
        for use_h in (True, False):
            t0 = time.perf_counter()
            runs[use_h] = [search(graph, a, b, start_sec, use_h, max_speed=max_speed) for a, b in pairs]
            elapsed[use_h] = time.perf_counter() - t0
        astar, dijkstra = runs[True], runs[False]
        found = [x for x in astar if x['time'] is not None]
        same_cost = sum(x['time'] is not None and y['time'] is not None and abs(x['time'] - y['time']) < 1e-6
                        for x, y in zip(astar, dijkstra))
        exp_a = statistics.mean(x['expanded'] for x in astar)
        exp_d = statistics.mean(x['expanded'] for x in dijkstra)
        minutes = [x['time'] / 60 for x in found]
        transfer_count = {}
        for x in found:
            transfer_count[x['transfers']] = transfer_count.get(x['transfers'], 0) + 1
        longest = max((x['time'], p) for x, p in zip(astar, pairs) if x['time'] is not None)

        print(f'\n== Khởi hành {label} ==')
        print(f'Cặp tìm được đường: {len(found)}/{len(pairs)}')
        print(f'A* trùng chi phí với Dijkstra: {same_cost}/{len(pairs)} cặp')
        print(f'Số nút mở rộng trung bình: A* = {exp_a:.1f}, Dijkstra = {exp_d:.1f} '
              f'(A* giảm {100 * (1 - exp_a / exp_d):.1f}%)')
        print(f'Thời gian chạy Python trung bình mỗi truy vấn: A* = {1000 * elapsed[True] / len(pairs):.3f} ms, '
              f'Dijkstra = {1000 * elapsed[False] / len(pairs):.3f} ms')
        print(f'Thời gian hành trình (phút): trung bình {statistics.mean(minutes):.1f}, '
              f'trung vị {statistics.median(minutes):.1f}, dài nhất {max(minutes):.1f}')
        print(f'Hành trình dài nhất: {longest[1][0]} -> {longest[1][1]}')
        print('Số lần đổi tuyến:', dict(sorted(transfer_count.items())))


if __name__ == '__main__':
    main()
