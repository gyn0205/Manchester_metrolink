import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { TramFront, LogOut, ShieldCheck } from 'lucide-react';
import RouteList from './RouteList';
import { getAuth, logout } from '../services/api';

// Giờ hiện tại của máy dạng HH:MM, làm giá trị mặc định cho ô giờ khởi hành
const nowHHMM = () => new Date().toTimeString().slice(0, 5);

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-metro';
const labelClass = 'mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500';

/**
 * Cột trái của trang tìm đường: form nhập ga, giờ, chế độ; danh sách lộ trình bên dưới.
 * Props: stations (mọi nút), onSearch(startId, endId, mode, time), loading, result, error.
 */
export default function Sidebar({ stations, onSearch, loading, result, error }) {
  const navigate = useNavigate();
  const [startName, setStartName] = useState('');
  const [endName, setEndName] = useState('');
  const [mode, setMode] = useState('1');
  const [time, setTime] = useState(nowHHMM);  // truyền hàm: chỉ tính một lần khi component mở
  const [formError, setFormError] = useState('');

  // Mỗi ga có một nút cho mỗi tuyến, nên tên lặp lại (Victoria có 6 nút). Gợi ý chỉ gồm tên không trùng.
  const names = useMemo(() => [...new Set(stations.map((s) => s.name))].sort(), [stations]);

  // Nút đầu tiên có đúng tên đó VÀ đang mở. Gửi một nút là đủ: lõi C++ xuất phát từ mọi nút cùng tên
  // ga đi và dừng ở bất kỳ nút nào cùng tên ga đến. Phải lọc nút đang mở vì metro.exe chỉ nạp nút
  // status = 1 — gửi một nút đang đóng sẽ nhận "Not found" dù các tuyến khác của ga vẫn chạy.
  const openNodeOf = (name) => stations.find((s) => s.name === name.trim() && s.status === 1)?.id;

  const handleSubmit = (e) => {
    e.preventDefault();  // chặn trình duyệt tải lại trang khi gửi form
    const startId = openNodeOf(startName);
    const endId = openNodeOf(endName);
    if (startId === undefined || endId === undefined) {
      // Không gửi yêu cầu: tên không có trong danh sách, hoặc mọi nút của ga đang đóng
      setFormError('Vui lòng chọn đúng tên ga từ danh sách gợi ý (ga phải đang hoạt động).');
      return;
    }
    setFormError('');
    onSearch(startId, endId, mode, time);
  };

  const handleLogout = () => {
    logout();
    navigate('/auth');
  };

  const message = formError || error;

  return (
    <div className="z-20 flex h-screen w-[340px] flex-col border-r border-slate-200 bg-white shadow-[4px_0_24px_rgba(0,0,0,0.05)]">
      <div className="flex items-center justify-between border-b border-slate-100 p-6">
        <div className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-metro">
            <TramFront className="h-5 w-5" />
          </span>
          MANCHESTER METROLINK
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="start" className={labelClass}>Ga xuất phát</label>
            <input id="start" list="station-list" value={startName} onChange={(e) => setStartName(e.target.value)}
              placeholder="Gõ để tìm tên ga..." className={inputClass} required />
          </div>
          <div>
            <label htmlFor="end" className={labelClass}>Ga đến</label>
            <input id="end" list="station-list" value={endName} onChange={(e) => setEndName(e.target.value)}
              placeholder="Gõ để tìm tên ga..." className={inputClass} required />
          </div>
          {/* Một datalist dùng chung cho hai ô nhập */}
          <datalist id="station-list">
            {names.map((name) => <option key={name} value={name} />)}
          </datalist>

          <div className="flex gap-3">
            <div className="flex-1">
              <label htmlFor="time" className={labelClass}>Khởi hành</label>
              <input id="time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} required />
            </div>
            <div className="flex-1">
              <label htmlFor="mode" className={labelClass}>Tiêu chí</label>
              <select id="mode" value={mode} onChange={(e) => setMode(e.target.value)} className={inputClass}>
                <option value="1">Nhanh nhất</option>
                <option value="2">Ít chuyển</option>
              </select>
            </div>
          </div>

          {message && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{message}</p>}

          <button type="submit" disabled={loading}
            className="w-full rounded-lg bg-metro p-3 font-semibold text-slate-900 shadow-md transition-colors hover:bg-metro-dark disabled:opacity-50">
            {loading ? 'Đang tính...' : 'Tìm đường'}
          </button>
        </form>

        <div className="mt-4 flex gap-2">
          {getAuth().role === 'admin' && (
            <button onClick={() => navigate('/admin')}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-100 p-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-200">
              <ShieldCheck className="h-4 w-4" /> Quản trị
            </button>
          )}
          <button onClick={handleLogout}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-100 p-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-200">
            <LogOut className="h-4 w-4" /> Đăng xuất
          </button>
        </div>

        <RouteList result={result} />
      </div>
    </div>
  );
}
