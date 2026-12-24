// =====================================================================================
// api.js — nơi DUY NHẤT trong frontend gọi fetch tới /api/...
//
// Đây là lớp "phiên dịch" giữa API (tên cột của CSDL) và giao diện. Mọi component khác chỉ gọi
// các hàm ở đây, nên khi API đổi chỉ phải sửa file này. Đường dẫn luôn tương đối (/api/...):
// Vite proxy chuyển tới server.js (xem vite.config.js).
// =====================================================================================

// Ba khóa lưu trong localStorage sau khi đăng nhập
const AUTH_KEYS = ['token', 'role', 'username'];

export const getAuth = () => ({
  token: localStorage.getItem('token'),
  role: localStorage.getItem('role'),
  username: localStorage.getItem('username'),
});

export function logout() {
  AUTH_KEYS.forEach((k) => localStorage.removeItem(k));
}

/**
 * Gửi yêu cầu, đọc JSON. Phản hồi lỗi (response.ok = false) -> ném Error với `message` máy chủ trả về,
 * để component hiển thị đúng lý do. Lỗi mạng (server chưa chạy) cũng thành Error có thông báo rõ.
 */
async function request(url, options = {}) {
  const offline = 'Không kết nối được máy chủ. server.js đã chạy chưa?';
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error(offline);
  }
  // server.js luôn trả JSON. Body không phải JSON nghĩa là phản hồi đến từ proxy của Vite
  // (ví dụ 502 khi server.js chưa chạy), không phải từ server.js.
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const err = new Error(data?.message || (data ? `Lỗi ${response.status}` : offline));
    err.status = response.status;
    throw err;
  }
  return data;
}

const jsonBody = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// ----- Công khai ---------------------------------------------------------------------------

/** Danh sách nút, đổi tên trường: node_id -> id, stop_name -> name, stop_lat -> lat, stop_lon -> lon. */
export async function getStations() {
  try {
    const rows = await request('/api/stations');
    return rows.map((s) => ({ id: s.node_id, name: s.stop_name, lat: s.stop_lat, lon: s.stop_lon, status: s.status }));
  } catch (err) {
    console.error('getStations:', err.message);
    return [];
  }
}

/**
 * Tìm đường. Trả nguyên JSON của metro.exe ({status: 'success', total_time, path} hoặc
 * {status: 'error', message}); lỗi mạng hay lỗi máy chủ cũng trả về dạng {status: 'error', message}.
 */
export async function getRoute(start, end, mode, time) {
  const query = `start=${start}&end=${end}&mode=${mode}&time=${encodeURIComponent(time)}`;
  try {
    return await request(`/api/routing?${query}`);
  } catch (err) {
    return { status: 'error', message: err.message };
  }
}

/** Đăng nhập; thành công thì lưu token, role, username vào localStorage và trả role. */
export async function login(username, password) {
  const data = await request('/api/login', jsonBody('POST', { username, password }));
  localStorage.setItem('token', data.token);
  localStorage.setItem('role', data.role);
  localStorage.setItem('username', data.username);
  return data.role;
}

export const register = (username, password) => request('/api/register', jsonBody('POST', { username, password }));

// ----- Quản trị: mọi lời gọi /api/admin đi qua authFetch --------------------------------------

/**
 * Gửi kèm header `Authorization: Bearer <token>`. Nếu máy chủ trả 401 (thiếu token, token hết hạn
 * hay bị sửa) thì xóa thông tin đăng nhập và đưa người dùng về /auth.
 * 403 (đã đăng nhập nhưng không phải admin) chỉ ném lỗi để giao diện báo, không đăng xuất.
 */
export async function authFetch(url, options = {}) {
  const headers = { ...options.headers, Authorization: `Bearer ${getAuth().token}` };
  try {
    return await request(url, { ...options, headers });
  } catch (err) {
    if (err.status === 401) {
      logout();
      window.location.assign('/auth');
    }
    throw err;
  }
}

export const setStationStatus = (stationId, status) =>
  authFetch('/api/admin/station/status', jsonBody('POST', { stationId, status }));

export const getPeakHours = () => authFetch('/api/admin/peak-hours');

export const addPeakHour = (peak) => authFetch('/api/admin/peak-hours', jsonBody('POST', peak));

export const deletePeakHour = (id) => authFetch(`/api/admin/peak-hours/${id}`, { method: 'DELETE' });

/** Danh sách nút cho bảng quản trị: giữ nguyên tên cột của CSDL (node_id, stop_name...). Lỗi thì ném. */
export const getStationsRaw = () => request('/api/stations');
