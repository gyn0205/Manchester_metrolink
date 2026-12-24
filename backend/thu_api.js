// =====================================================================================
// thu_api.js — bộ kiểm thử API (cần server.js đang chạy và MySQL đã import database.sql)
//
// Gọi lần lượt cả 8 endpoint, gồm cả trường hợp sai (tham số sai, thiếu token, token của người
// dùng thường), và các kịch bản quản trị của tuần 7 (đóng Market Street, đóng Victoria, thêm
// khung giờ). Sau mỗi thao tác ghi, chạy check_sync.js để chắc chắn MySQL và SQLite khớp.
//
// Tự dọn dẹp: tạo hai tài khoản thử (một được nâng quyền admin trực tiếp trong MySQL), cuối cùng
// mở lại mọi nút, xóa khung giờ thử và xóa hai tài khoản — kể cả khi có phép thử thất bại.
//
// Chạy:  cd backend && node thu_api.js        (mã thoát 0 = mọi phép thử đạt)
// =====================================================================================
const path = require('path');
const { execFileSync } = require('child_process');
const mysql = require('mysql2/promise');
const sqlite3 = require('sqlite3');

try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* dùng biến môi trường có sẵn */ }
const env = process.env;
const BASE = env.API_URL || `http://localhost:${env.PORT || 3000}`;

let passed = 0;
const failed = [];
function check(name, ok, detail = '') {
    if (ok) passed++; else failed.push(name);
    console.log(`${ok ? 'ĐẠT ' : 'LỖI '} ${name}${ok || !detail ? '' : '  -> ' + detail}`);
}

// Gọi API, trả {status, body}. Body luôn được đọc dạng JSON (mọi phản hồi của server là JSON).
async function api(method, url, { body, token, raw } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(BASE + url, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    return { status: res.status, body: await res.json() };
}
const route = (start, end, mode, time) => api('GET', `/api/routing?start=${start}&end=${end}&mode=${mode}&time=${encodeURIComponent(time)}`);
const transfersAt = (result) => (result.path || []).filter((s) => s.is_transfer).map((s) => s.name);
const minutes = (result) => result.total_time / 60;

function syncOk() {
    try {
        execFileSync(process.execPath, [path.join(__dirname, 'check_sync.js')], { stdio: 'pipe' });
        return true;
    } catch (err) {
        console.log(String(err.stdout));
        return false;
    }
}

async function main() {
    // node_id, tên ga và tuyến lấy từ SQLite để không phụ thuộc vào thứ tự node_id của một feed cụ thể
    const nodes = await new Promise((resolve, reject) => {
        const db = new sqlite3.Database(path.join(__dirname, 'metrolink.db'), sqlite3.OPEN_READONLY);
        db.all('SELECT node_id, stop_name, line FROM Tram', (err, rows) => { db.close(); err ? reject(err) : resolve(rows); });
    });
    const idsOf = (name) => nodes.filter((n) => n.stop_name === name).map((n) => n.node_id);
    const first = (name) => idsOf(name)[0];
    const my = await mysql.createConnection({
        host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 3306), user: env.DB_USER || 'root',
        password: env.DB_PASSWORD || '', database: env.DB_NAME || 'metrolink',
    });
    const suffix = Date.now();
    const adminName = `thu_admin_${suffix}`, userName = `thu_user_${suffix}`, password = 'MatKhauThu#1';
    let adminToken, userToken, addedPeakId;

    try {
        // ---------- Công khai: danh sách ga ----------
        let r = await api('GET', '/api/stations');
        check('GET /api/stations trả đủ nút', r.status === 200 && r.body.length === nodes.length, `${r.status} ${r.body.length}`);
        check('Mỗi nút có đủ 5 trường', r.body.every((s) => ['node_id', 'stop_name', 'stop_lat', 'stop_lon', 'status'].every((k) => k in s)));
        check('Mọi nút đang mở trước khi thử', r.body.every((s) => s.status === 1));

        // ---------- Tìm đường ----------
        r = await route(first('Altrincham'), first('Bury'), 1, '12:00');
        check('Altrincham -> Bury 12:00 = 62 phút, không đổi tuyến', r.body.total_time === 3720 && !transfersAt(r.body).length, JSON.stringify(r.body).slice(0, 80));
        r = await route(first('Altrincham'), first('Bury'), 1, '08:00');
        check('Altrincham -> Bury 08:00 = 93 phút (cao điểm)', minutes(r.body) === 93, minutes(r.body));
        r = await route(first('Manchester Airport'), first('Rochdale Town Centre'), 1, '12:00');
        check('Airport -> Rochdale TC 12:00 = 117 phút, đổi tại Victoria', minutes(r.body) === 117 && transfersAt(r.body).join() === 'Victoria', `${minutes(r.body)} ${transfersAt(r.body)}`);
        r = await route(first('Manchester Airport'), first('Rochdale Town Centre'), 1, '08:00');
        check("Airport -> Rochdale TC 08:00 = 150,5 phút, đổi tại St Peter's Square", minutes(r.body) === 150.5 && transfersAt(r.body).join() === "St Peter's Square", `${minutes(r.body)} ${transfersAt(r.body)}`);
        r = await route(first('Manchester Airport'), first('Rochdale Town Centre'), 2, '12:00');
        check('Chế độ 2: Airport -> Rochdale TC 1 lần đổi tuyến', transfersAt(r.body).length === 1, transfersAt(r.body));
        r = await route(first('Victoria'), first('Victoria'), 1, '12:00');
        check('Ga đi trùng ga đến: 0 giây, 1 phần tử', r.body.total_time === 0 && r.body.path.length === 1);
        r = await route(99999, first('Bury'), 1, '12:00');
        check('Nút không tồn tại: "Not found"', r.status === 200 && r.body.status === 'error' && r.body.message === 'Not found');
        for (const [label, q] of [['start không phải số', 'start=abc&end=1&mode=1&time=12:00'],
                                  ['mode = 3', 'start=1&end=2&mode=3&time=12:00'],
                                  ['time = 25:00', 'start=1&end=2&mode=1&time=25:00'],
                                  ['time có ký tự lạ (chèn lệnh)', 'start=1&end=2&mode=1&time=12:00%26calc'],
                                  ['thiếu tham số', 'start=1']]) {
            r = await api('GET', '/api/routing?' + q);
            check(`Routing ${label} -> 400`, r.status === 400 && typeof r.body.message === 'string', r.status);
        }

        // ---------- Đăng ký, đăng nhập ----------
        r = await api('POST', '/api/register', { body: { username: adminName, password } });
        check('Đăng ký tài khoản mới', r.status === 200 && r.body.success === true, JSON.stringify(r.body));
        await api('POST', '/api/register', { body: { username: userName, password } });
        r = await api('POST', '/api/register', { body: { username: adminName, password } });
        check('Đăng ký trùng tên -> 400', r.status === 400, r.status);
        r = await api('POST', '/api/register', { body: { username: '  ', password: '' } });
        check('Đăng ký rỗng -> 400', r.status === 400, r.status);
        r = await api('POST', '/api/register', { raw: '{không phải json' });
        check('Body không phải JSON -> 400', r.status === 400, r.status);
        const [[{ password: hash }]] = await my.query('SELECT password FROM users WHERE username = ?', [adminName]);
        check('Mật khẩu lưu dạng băm bcrypt ($2b$)', hash.startsWith('$2b$'));
        r = await api('POST', '/api/login', { body: { username: adminName, password: 'sai' } });
        check('Đăng nhập sai mật khẩu -> 401', r.status === 401, r.status);
        r = await api('POST', '/api/login', { body: { username: 'khong_ton_tai_' + suffix, password } });
        check('Đăng nhập tài khoản không tồn tại -> 401', r.status === 401, r.status);
        r = await api('POST', '/api/login', { body: { username: userName, password } });
        userToken = r.body.token;
        check('Đăng nhập người dùng thường: role = user', r.status === 200 && r.body.role === 'user' && !!userToken);
        await my.query("UPDATE users SET role = 'admin' WHERE username = ?", [adminName]);  // như lệnh UPDATE ở Bước 8.6
        r = await api('POST', '/api/login', { body: { username: adminName, password } });
        adminToken = r.body.token;
        check('Đăng nhập admin: role = admin', r.status === 200 && r.body.role === 'admin' && r.body.username === adminName);

        // ---------- Phân quyền /api/admin ----------
        r = await api('GET', '/api/admin/peak-hours');
        check('Admin API thiếu token -> 401', r.status === 401, r.status);
        r = await api('GET', '/api/admin/peak-hours', { token: 'abc.def.ghi' });
        check('Admin API token giả -> 401', r.status === 401, r.status);
        // Người dùng tự sửa role trong payload: chữ ký không còn khớp
        const [h, , s] = userToken.split('.');
        const forged = [h, Buffer.from(JSON.stringify({ id: 1, role: 'admin' })).toString('base64url'), s].join('.');
        r = await api('GET', '/api/admin/peak-hours', { token: forged });
        check('Admin API token bị sửa role -> 401', r.status === 401, r.status);
        r = await api('GET', '/api/admin/peak-hours', { token: userToken });
        check('Admin API token người dùng thường -> 403', r.status === 403, r.status);
        r = await api('POST', '/api/admin/station/status', { token: userToken, body: { stationId: first('Bury'), status: 0 } });
        check('Người dùng thường đóng ga -> 403', r.status === 403, r.status);
        r = await api('GET', '/api/admin/peak-hours', { token: adminToken });
        check('Admin xem khung giờ: 2 khung mặc định', r.status === 200 && r.body.length === 2, JSON.stringify(r.body));

        // ---------- Đóng / mở ga ----------
        const setStatus = (stationId, status) => api('POST', '/api/admin/station/status', { token: adminToken, body: { stationId, status } });
        r = await setStatus(99999, 0);
        check('Đóng nút không tồn tại -> 404', r.status === 404, r.status);
        r = await setStatus(first('Bury'), 5);
        check('status = 5 -> 400', r.status === 400, r.status);
        r = await setStatus(String(first('Bury')), 0);
        check('stationId dạng chuỗi -> 400', r.status === 400, r.status);

        r = await route(first('Bury'), first('Piccadilly'), 1, '12:00');
        check('Bury -> Piccadilly 12:00 = 38 phút, không đổi tuyến', minutes(r.body) === 38 && !transfersAt(r.body).length, minutes(r.body));
        for (const id of idsOf('Market Street')) await setStatus(id, 0);
        check('Đóng cả Market Street: hai CSDL đồng bộ', syncOk());
        r = await route(first('Bury'), first('Piccadilly'), 1, '12:00');
        check('Đóng Market Street: Bury -> Piccadilly 47 phút, 1 lần đổi tuyến', minutes(r.body) === 47 && transfersAt(r.body).length === 1, `${minutes(r.body)} ${transfersAt(r.body)}`);
        for (const id of idsOf('Market Street')) await setStatus(id, 1);
        r = await route(first('Bury'), first('Piccadilly'), 1, '12:00');
        check('Mở lại Market Street: trở lại 38 phút', minutes(r.body) === 38, minutes(r.body));

        const victoria = idsOf('Victoria');
        const victoriaNavy = nodes.find((n) => n.stop_name === 'Victoria' && n.line === 'Navy Line').node_id;
        await setStatus(victoriaNavy, 0);
        r = await route(first('Manchester Airport'), first('Rochdale Town Centre'), 1, '12:00');
        check('Đóng Victoria (Navy Line): vẫn 117 phút, không đổi tại Victoria', minutes(r.body) === 117 && !transfersAt(r.body).includes('Victoria'), `${minutes(r.body)} ${transfersAt(r.body)}`);
        for (const id of victoria) await setStatus(id, 0);
        r = await route(first('Manchester Airport'), first('Rochdale Town Centre'), 1, '12:00');
        check('Đóng cả Victoria: Airport -> Rochdale TC "Not found"', r.body.status === 'error', JSON.stringify(r.body).slice(0, 80));
        for (const id of victoria.slice(1)) await setStatus(id, 1);  // chỉ nút đầu tiên của Victoria còn đóng
        r = await route(victoria[1], first('Bury'), 1, '12:00');
        check('Nút đầu Victoria đóng, gửi nút đang mở: Victoria -> Bury tìm được', r.body.status === 'success');
        for (const id of victoria) await setStatus(id, 1);
        r = await route(first('Manchester Airport'), first('Rochdale Town Centre'), 1, '12:00');
        check('Mở lại Victoria: 117 phút, đổi tại Victoria', minutes(r.body) === 117 && transfersAt(r.body).join() === 'Victoria');
        check('Sau khi mở lại mọi ga: đồng bộ', syncOk());

        // ---------- Khung giờ cao điểm ----------
        const addPeak = (body) => api('POST', '/api/admin/peak-hours', { token: adminToken, body });
        for (const [label, body] of [
            ['giờ bắt đầu >= giờ kết thúc', { gio_bat_dau: '13:00', gio_ket_thuc: '12:00', he_so_luu_luong: 2, thoi_gian_cho_tau: 600 }],
            ['hệ số < 1', { gio_bat_dau: '12:00', gio_ket_thuc: '13:00', he_so_luu_luong: 0.5, thoi_gian_cho_tau: 600 }],
            ['giây chờ âm', { gio_bat_dau: '12:00', gio_ket_thuc: '13:00', he_so_luu_luong: 2, thoi_gian_cho_tau: -1 }],
            ['hệ số dạng chuỗi', { gio_bat_dau: '12:00', gio_ket_thuc: '13:00', he_so_luu_luong: '2', thoi_gian_cho_tau: 600 }],
            ['giờ sai định dạng', { gio_bat_dau: '7:00', gio_ket_thuc: '13:00', he_so_luu_luong: 2, thoi_gian_cho_tau: 600 }],
        ]) {
            r = await addPeak(body);
            check(`Thêm khung giờ ${label} -> 400`, r.status === 400, r.status);
        }
        r = await addPeak({ gio_bat_dau: '12:00', gio_ket_thuc: '13:00', he_so_luu_luong: 2, thoi_gian_cho_tau: 600 });
        addedPeakId = r.body.id;
        check('Thêm khung 12:00-13:00 hệ số 2 chờ 600', r.status === 200 && Number.isInteger(addedPeakId), JSON.stringify(r.body));
        check('Sau khi thêm khung giờ: đồng bộ (cùng id)', syncOk());
        r = await route(first('Altrincham'), first('Bury'), 1, '12:00');
        check('Có khung mới: Altrincham -> Bury 12:00 = 94,5 phút', r.body.total_time === 5670, r.body.total_time);
        r = await api('DELETE', `/api/admin/peak-hours/${addedPeakId}`, { token: adminToken });
        check('Xóa khung giờ vừa thêm', r.status === 200, r.status);
        r = await api('DELETE', `/api/admin/peak-hours/${addedPeakId}`, { token: adminToken });
        if (r.status === 404) addedPeakId = undefined;
        check('Xóa lại lần nữa -> 404', r.status === 404, r.status);
        r = await api('DELETE', '/api/admin/peak-hours/abc', { token: adminToken });
        check('Xóa với id không phải số -> 400', r.status === 400, r.status);
        r = await route(first('Altrincham'), first('Bury'), 1, '12:00');
        check('Xóa khung: trở lại 62 phút', r.body.total_time === 3720, r.body.total_time);
        check('Sau khi xóa khung giờ: đồng bộ', syncOk());

        r = await api('GET', '/api/khong-co');
        check('Đường dẫn API không tồn tại -> 404 JSON', r.status === 404 && typeof r.body.message === 'string');
    } finally {
        // Hoàn tác mọi thay đổi, kể cả khi phép thử ở trên ném lỗi giữa chừng
        if (adminToken) {
            const [closed] = await my.query('SELECT node_id FROM tram WHERE status = 0');
            for (const { node_id } of closed)
                await api('POST', '/api/admin/station/status', { token: adminToken, body: { stationId: node_id, status: 1 } });
            if (addedPeakId) await api('DELETE', `/api/admin/peak-hours/${addedPeakId}`, { token: adminToken });
        }
        await my.query('DELETE FROM users WHERE username IN (?, ?)', [adminName, userName]);
        await my.end();
    }
    console.log(`\n${passed} đạt, ${failed.length} lỗi${failed.length ? ': ' + failed.join('; ') : ''}`);
    process.exitCode = failed.length ? 1 : 0;
}

main().catch((err) => { console.error('❌ Không chạy được bộ kiểm thử:', err.message); process.exitCode = 1; });
