import { useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Polyline, Marker, Popup, Tooltip, CircleMarker, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';  // thiếu file này bản đồ hiện thành các mảnh ảnh rời rạc

const CENTER = [53.479, -2.236];  // trung tâm Manchester
const ZOOM = 11;                  // mạng trải từ vĩ độ 53,37 đến 53,62 nên cần zoom xa hơn bản Madrid

// Biểu tượng tự vẽ bằng L.divIcon (HTML + CSS). Biểu tượng ảnh mặc định của Leaflet không tự tải được
// khi đóng gói bằng Vite; divIcon không cần file ảnh nào.
const dot = (size, style) => L.divIcon({
  className: '',
  html: `<div style="width:${size}px;height:${size}px;border:2px solid white;box-shadow:0 0 4px rgba(0,0,0,.4);${style}"></div>`,
  iconSize: [size, size],
  iconAnchor: [size / 2, size / 2],
});
const ICONS = {
  start: dot(18, 'background:#16a34a;border-radius:50%'),
  end: dot(18, 'background:#dc2626;border-radius:50%'),
  middle: dot(10, 'background:#1e293b;border-radius:50%'),
  transfer: dot(14, 'background:#f97316;transform:rotate(45deg)'),
};

/**
 * MapContainer chỉ đọc center/zoom MỘT LẦN lúc tạo bản đồ. Muốn di chuyển bản đồ sau đó phải dùng
 * đối tượng bản đồ lấy từ useMap() trong một component con. Component này thu phóng vừa khít lộ trình
 * mỗi khi lộ trình đổi.
 */
function FitBounds({ positions }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length) map.fitBounds(L.latLngBounds(positions), { padding: [40, 40] });
  }, [map, positions]);
  return null;
}

/** Loại biểu tượng của phần tử thứ index trong path. Điểm đổi tuyến = tên trùng với phần tử kế tiếp. */
function iconType(path, index) {
  if (index === 0) return 'start';
  if (index === path.length - 1) return 'end';
  if (path[index + 1].name === path[index].name) return 'transfer';
  return 'middle';
}

export default function MapView({ stations, result }) {
  const path = useMemo(() => result?.path ?? [], [result]);
  const positions = useMemo(() => path.map((p) => [p.lat, p.lon]), [path]);

  // Một chấm xám cho mỗi TÊN ga (không phải mỗi nút), bỏ các ga đang nằm trên lộ trình.
  // Lọc theo tên vì JSON của metro.exe không có id.
  const backgroundStations = useMemo(() => {
    const onPath = new Set(path.map((p) => p.name));
    const seen = new Set();
    return stations.filter((s) => !onPath.has(s.name) && !seen.has(s.name) && seen.add(s.name));
  }, [stations, path]);

  return (
    <div className="relative h-screen w-full">
      <MapContainer center={CENTER} zoom={ZOOM} className="z-0 h-full w-full">
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
        <FitBounds positions={positions} />

        {backgroundStations.map((s) => (
          <CircleMarker key={s.id} center={[s.lat, s.lon]} radius={4}
            pathOptions={{ fillColor: '#94a3b8', color: '#f8fafc', weight: 1.5, fillOpacity: 0.9 }}>
            <Tooltip direction="top" offset={[0, -5]}>{s.name}</Tooltip>
          </CircleMarker>
        ))}

        {path.length > 0 && (
          // key đổi theo lộ trình để Leaflet tạo lại đường vẽ và nhãn, không giữ nhãn của lộ trình cũ
          <Polyline key={`${path[0].name}-${path.at(-1).name}-${result.total_time}`} positions={positions}
            pathOptions={{ color: '#f2c500', weight: 7, lineCap: 'round', lineJoin: 'round' }}>
            <Tooltip permanent direction="center" className="font-bold">
              {Math.round(result.total_time / 60)} phút
            </Tooltip>
          </Polyline>
        )}

        {path.map((step, index) => {
          const type = iconType(path, index);
          return (
            <Marker key={index} position={[step.lat, step.lon]} icon={ICONS[type]}>
              <Popup>
                <b>{step.name}</b>
                {type === 'transfer' && <div className="text-orange-600">Đổi tuyến (chờ chuyến sau)</div>}
                {index > 0 && <div>Phút thứ {Math.round(step.arrival_time / 60)}</div>}
              </Popup>
              {(type === 'start' || type === 'end') && (
                <Tooltip permanent direction={type === 'start' ? 'top' : 'bottom'} offset={[0, type === 'start' ? -10 : 10]}>
                  {step.name}
                </Tooltip>
              )}
            </Marker>
          );
        })}
      </MapContainer>

      {/* Khung chú thích. Dòng ghi nguồn TfGM là yêu cầu của giấy phép dữ liệu (OGL/ODbL). */}
      <div className="pointer-events-none absolute bottom-6 right-6 z-[1000] rounded-xl border border-slate-200 bg-white/95 p-4 text-xs font-semibold text-slate-700 shadow-lg">
        <h4 className="mb-3 border-b pb-2 text-sm font-bold uppercase tracking-wider text-slate-800">Chú thích</h4>
        <ul className="space-y-2.5">
          <li className="flex items-center gap-3"><span className="h-4 w-4 rounded-full border-2 border-white bg-green-600 shadow" />Ga xuất phát</li>
          <li className="flex items-center gap-3"><span className="h-4 w-4 rounded-full border-2 border-white bg-red-600 shadow" />Ga kết thúc</li>
          <li className="flex items-center gap-3"><span className="ml-[3px] h-2.5 w-2.5 rounded-full bg-slate-800" />Ga trung gian</li>
          <li className="flex items-center gap-3"><span className="ml-[1px] h-3.5 w-3.5 rotate-45 border-2 border-white bg-orange-500 shadow" />Đổi tuyến (chờ tàu)</li>
          <li className="flex items-center gap-3"><span className="h-1.5 w-5 rounded-full bg-metro" />Lộ trình</li>
          <li className="flex items-center gap-3"><span className="ml-[3px] h-2.5 w-2.5 rounded-full bg-slate-400" />Các ga khác</li>
        </ul>
        <p className="mt-3 border-t pt-2 font-normal text-slate-500">Contains Transport for Greater Manchester data</p>
      </div>
    </div>
  );
}
