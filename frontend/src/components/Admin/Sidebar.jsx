import { useNavigate } from 'react-router-dom';
import { TramFront, Clock, LogOut, Map } from 'lucide-react';
import { getAuth, logout } from '../../services/api';

const TABS = [
  { id: 'stations', label: 'Quản lý ga', Icon: TramFront },
  { id: 'peakhours', label: 'Giờ cao điểm', Icon: Clock },
];

/** Thanh bên của trang quản trị: hai nút đổi tab, sang trang tìm đường, tên người dùng, đăng xuất. */
export default function Sidebar({ tab, setTab }) {
  const navigate = useNavigate();
  const { username } = getAuth();

  const handleLogout = () => {
    logout();
    navigate('/auth');
  };

  const itemClass = 'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 font-medium transition-colors';

  return (
    <aside className="flex h-full w-64 flex-col bg-slate-900 text-slate-300">
      <div className="mb-6 flex h-16 items-center gap-2 border-b border-slate-800 px-6 text-lg font-bold text-white">
        <span className="flex h-8 w-8 items-center justify-center rounded bg-metro text-slate-900">M</span>
        Metrolink
      </div>

      <nav className="flex-1 space-y-1 px-3">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
            className={`${itemClass} ${tab === id ? 'bg-metro text-slate-900' : 'hover:bg-slate-800 hover:text-white'}`}>
            <Icon className="h-5 w-5" /> {label}
          </button>
        ))}
        <button onClick={() => navigate('/user')} className={`${itemClass} hover:bg-slate-800 hover:text-white`}>
          <Map className="h-5 w-5" /> Trang tìm đường
        </button>
      </nav>

      <div className="border-t border-slate-800 p-4">
        <div className="mb-4 px-2">
          <div className="text-sm font-semibold text-white">{username}</div>
          <div className="text-xs text-slate-400">Quản trị viên</div>
        </div>
        <button onClick={handleLogout} className={`${itemClass} text-slate-400 hover:bg-slate-800 hover:text-white`}>
          <LogOut className="h-5 w-5" /> Đăng xuất
        </button>
      </div>
    </aside>
  );
}
