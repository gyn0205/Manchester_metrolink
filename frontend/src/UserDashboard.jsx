import { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import MapView from './components/MapView';
import { getStations, getRoute } from './services/api';

/**
 * Trang tìm đường. Giữ toàn bộ state dùng chung của hai nhánh:
 *   Sidebar (form + RouteList) và MapView đều cần danh sách ga và kết quả tìm đường,
 *   nên state đặt ở component cha chung gần nhất này rồi truyền xuống.
 *
 * Đường đi của dữ liệu khi bấm "Tìm đường":
 *   Sidebar.handleSubmit -> handleSearch -> api.getRoute -> GET /api/routing -> metro.exe
 *   -> setResult -> RouteList và MapView vẽ lại.
 */
export default function UserDashboard() {
  const [stations, setStations] = useState([]);  // mọi nút (ga, tuyến): {id, name, lat, lon, status}
  const [result, setResult] = useState(null);    // JSON của metro.exe khi tìm thấy, null khi chưa có
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Tải danh sách ga một lần khi trang mở (mảng phụ thuộc rỗng).
  // getStations trả mảng rỗng khi lỗi -> báo rõ thay vì để người dùng tưởng nhập sai tên ga.
  useEffect(() => {
    getStations().then((list) => {
      setStations(list);
      if (!list.length) setError('Không tải được danh sách ga. server.js đã chạy chưa? Tải lại trang sau khi bật server.');
    });
  }, []);

  const handleSearch = async (startId, endId, mode, time) => {
    setLoading(true);
    setError('');
    try {
      const data = await getRoute(startId, endId, mode, time);
      if (data.status === 'success' && data.path) {
        setResult(data);
      } else {
        // "Not found" của metro.exe: không có đường (ví dụ ga bị đóng chặn mọi lối đi)
        setResult(null);
        setError(data.message === 'Not found' ? 'Không tìm thấy đường đi (có thể ga đang bảo trì).' : data.message);
      }
    } finally {
      setLoading(false);  // luôn tắt cờ đang tải, kể cả khi có lỗi, để nút không bị kẹt
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50">
      <Sidebar stations={stations} onSearch={handleSearch} loading={loading} result={result} error={error} />
      <div className="relative z-0 flex-1">
        <MapView stations={stations} result={result} />
      </div>
    </div>
  );
}
