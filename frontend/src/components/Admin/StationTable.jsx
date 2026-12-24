import { useState, useEffect, useCallback } from 'react';
import { Search, MapPin, SearchX, ServerCrash } from 'lucide-react';
import { ToggleSwitch } from './ToggleSwitch';
import { getStationsRaw, setStationStatus } from '../../services/api';

/**
 * Bảng đóng/mở nút. Mỗi dòng là một nút (ga, tuyến), nên một ga có thể có nhiều dòng cùng tên;
 * đóng hẳn một ga = gạt mọi dòng cùng tên. Dùng thẳng tên cột của CSDL vì đây là bảng quản trị dữ liệu.
 */
export default function StationTable({ notify }) {
  const [stations, setStations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState({});  // node_id -> true khi đang chờ máy chủ trả lời

  // Tải danh sách nút; mọi setState nằm trong callback của Promise (không gọi đồng bộ trong effect)
  const fetchStations = useCallback(() => getStationsRaw()
    .then(setStations, (err) => setError(err.message))
    .finally(() => setLoading(false)), []);

  useEffect(() => { fetchStations(); }, [fetchStations]);

  const retry = () => {
    setLoading(true);
    setError('');
    fetchStations();
  };

  const toggle = async (station) => {
    const id = station.node_id;
    const newStatus = Number(station.status) === 1 ? 0 : 1;  // MySQL trả số 0/1: so bằng số
    setPending((p) => ({ ...p, [id]: true }));  // khóa công tắc của nút này
    try {
      await setStationStatus(id, newStatus);
      // Chỉ cập nhật giao diện khi máy chủ đã ghi xong cả MySQL lẫn SQLite
      setStations((prev) => prev.map((s) => (s.node_id === id ? { ...s, status: newStatus } : s)));
      notify('success', `${station.stop_name} (#${id}): ${newStatus ? 'Hoạt động' : 'Bảo trì'}`);
    } catch (err) {
      notify('error', err.message);  // giữ nguyên trạng thái cũ
    } finally {
      setPending((p) => ({ ...p, [id]: false }));  // mở khóa dù thành công hay thất bại
    }
  };

  // Lọc theo tên ga hoặc theo ID, không phân biệt hoa thường
  const q = query.trim().toLowerCase();
  const visible = stations.filter((s) => s.stop_name.toLowerCase().includes(q) || String(s.node_id).includes(q));

  let body;
  if (loading) {
    body = <p className="p-8 text-center text-slate-400">Đang tải dữ liệu mạng lưới...</p>;
  } else if (error) {
    body = (
      <div className="flex flex-col items-center gap-3 p-8 text-center text-red-500">
        <ServerCrash className="h-12 w-12 text-red-400" />
        <p className="font-medium">Lỗi tải dữ liệu: {error}</p>
        <button onClick={retry} className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200">Thử lại</button>
      </div>
    );
  } else if (!visible.length) {
    body = (
      <div className="flex flex-col items-center gap-3 p-8 text-center text-slate-500">
        <SearchX className="h-10 w-10 text-slate-400" />
        <p>Không tìm thấy ga nào khớp "{query}"</p>
      </div>
    );
  } else {
    body = (
      <table className="min-w-full text-left text-sm">
        <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="w-24 px-6 py-4">ID</th>
            <th className="px-6 py-4">Tên ga</th>
            <th className="px-6 py-4">Tọa độ (lat, lon)</th>
            <th className="px-6 py-4 text-right">Trạng thái</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {visible.map((s) => {
            const active = Number(s.status) === 1;
            return (
              <tr key={s.node_id} className={active ? 'hover:bg-slate-50' : 'bg-red-50/40'}>
                <td className="px-6 py-3 font-mono text-slate-400">#{s.node_id}</td>
                <td className="px-6 py-3 font-semibold text-slate-900">{s.stop_name}</td>
                <td className="px-6 py-3 font-mono text-xs text-slate-500">
                  <MapPin className="mr-1 inline h-3.5 w-3.5 text-slate-400" />
                  {s.stop_lat.toFixed(4)}, {s.stop_lon.toFixed(4)}
                </td>
                <td className="px-6 py-3">
                  <div className="flex items-center justify-end gap-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${active ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600'}`}>
                      {active ? 'Hoạt động' : 'Bảo trì'}
                    </span>
                    <ToggleSwitch checked={active} disabled={!!pending[s.node_id]} onChange={() => toggle(s)}
                      label={`Trạng thái ${s.stop_name} #${s.node_id}`} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mb-6">
        <h2 className="text-xl font-bold text-slate-800">Danh sách ga (Manchester)</h2>
        <p className="mb-4 text-sm text-slate-500">
          Mỗi dòng là một nút (ga, tuyến). Tắt một nút để thuật toán tìm đường bỏ qua nút đó; muốn đóng hẳn một ga, tắt mọi dòng cùng tên.
        </p>
        <div className="relative w-96 max-w-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" placeholder="Tìm theo tên ga hoặc ID..." value={query} onChange={(e) => setQuery(e.target.value)}
            className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-10 pr-4 text-sm outline-none focus:ring-2 focus:ring-metro" />
        </div>
      </div>
      <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex-1 overflow-auto">{body}</div>
        <div className="border-t border-slate-200 bg-slate-50 px-6 py-3 text-sm text-slate-500">
          Hiển thị {visible.length} / {stations.length} nút
        </div>
      </div>
    </div>
  );
}
