// =====================================================================================
// server.js — API Express của Manchester Metrolink Routing
//
// Hai cơ sở dữ liệu, mỗi bên một việc:
//   - MySQL  (database `metrolink`): phục vụ web — danh sách ga, khung giờ, tài khoản.
//   - SQLite (backend/metrolink.db): file để lõi C++ metro.exe đọc trực tiếp mỗi lần tìm đường.
// Mọi thao tác ghi của Admin (đóng/mở ga, thêm/xóa khung giờ) phải ghi CẢ HAI bên; nếu chỉ
// ghi MySQL thì giao diện đổi mà thuật toán không đổi. Xem hàm writeBoth().
//
// Cấu hình đọc từ backend/.env (mẫu: .env.example). Không viết mật khẩu vào code.
// Chạy:  cd backend && node server.js
// =====================================================================================
const path = require('path');
const { execFile } = require('child_process');
const express = require('express');
const mysql = require('mysql2');
const sqlite3 = require('sqlite3');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

// ----- Cấu hình ------------------------------------------------------------------------
// process.loadEnvFile có sẵn từ Node 20.12 (không cần gói dotenv). Biến môi trường đã đặt sẵn
// (ví dụ khi chạy kiểm thử) được ưu tiên hơn giá trị trong file.
try {
    process.loadEnvFile(path.join(__dirname, '.env'));
} catch {
    console.warn('⚠️  Không thấy backend/.env — dùng biến môi trường hiện có. Mẫu: backend/.env.example');
}
const { DB_HOST = 'localhost', DB_PORT = '3306', DB_USER = 'root', DB_PASSWORD = '', DB_NAME = 'metrolink',
        JWT_SECRET, PORT = '3000' } = process.env;
if (!JWT_SECRET) {
    // Không có khóa bí mật thì không ký/kiểm tra token được -> dừng ngay, báo rõ lý do
    console.error('❌ Thiếu JWT_SECRET trong backend/.env');
    process.exit(1);
}

const EXE = path.join(__dirname, process.platform === 'win32' ? 'metro.exe' : 'metro');
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;  // HH:MM, 00:00 – 23:59
const DIGITS_RE = /^\d+$/;

// ----- Kết nối cơ sở dữ liệu -----------------------------------------------------------
// Pool tự mở lại kết nối khi MySQL khởi động lại; .promise() để dùng async/await
const db = mysql.createPool({
    host: DB_HOST, port: Number(DB_PORT), user: DB_USER, password: DB_PASSWORD, database: DB_NAME,
}).promise();

// Đường dẫn tuyệt đối: server chạy đúng dù được khởi động từ thư mục nào
const sqlite = new sqlite3.Database(path.join(__dirname, 'metrolink.db'), sqlite3.OPEN_READWRITE, (err) => {
    if (err) console.error('❌ Lỗi mở metrolink.db:', err.message);
});
// Bọc API callback của sqlite3 thành Promise
const sqliteRun = (sql, params) => new Promise((resolve, reject) =>
    sqlite.run(sql, params, function (err) { err ? reject(err) : resolve(this); }));  // this.changes = số dòng bị ảnh hưởng
const sqliteGet = (sql, params = []) => new Promise((resolve, reject) =>
    sqlite.get(sql, params, (err, row) => (err ? reject(err) : resolve(row))));

/**
 * Ghi đồng bộ hai CSDL: chạy `work(conn)` trong một transaction MySQL; trong `work`, ghi MySQL
 * qua `conn` rồi ghi SQLite. Nếu bất kỳ bước nào ném lỗi (kể cả SQLite thất bại sau khi MySQL đã
 * ghi), transaction MySQL bị ROLLBACK -> hai bên không bao giờ lệch nhau.
 */
async function writeBoth(work) {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        const result = await work(conn);
        await conn.commit();
        return result;
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

// Lỗi có mã HTTP: ném ra trong handler, middleware xử lý lỗi ở cuối file trả về đúng mã
class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

// ----- Ứng dụng --------------------------------------------------------------------------
const app = express();
app.use(express.json());  // đọc body JSON vào req.body
// Không cần cors(): frontend gọi qua proxy của Vite nên trình duyệt thấy cùng một nguồn.

// GET /api/stations — mọi nút (ga, tuyến), công khai
app.get('/api/stations', async (req, res) => {
    // Tên bảng chữ thường, đúng như database.sql (MySQL trên Linux phân biệt hoa thường)
    const [rows] = await db.query('SELECT node_id, stop_name, stop_lat, stop_lon, status FROM tram ORDER BY node_id');
    res.json(rows);
});

// GET /api/routing?start=&end=&mode=&time= — gọi metro.exe, trả nguyên JSON của nó
app.get('/api/routing', (req, res, next) => {
    const { start, end, mode, time } = req.query;
    // Kiểm tra từng tham số trước khi đưa cho chương trình ngoài
    if (!DIGITS_RE.test(start) || !DIGITS_RE.test(end)) throw new HttpError(400, 'start và end phải là node_id (số)');
    if (mode !== '1' && mode !== '2') throw new HttpError(400, 'mode phải là 1 hoặc 2');
    if (!TIME_RE.test(time)) throw new HttpError(400, 'time phải có dạng HH:MM');

    // execFile chạy thẳng file exe với mảng tham số, KHÔNG qua shell -> không thể chèn lệnh
    // (bản Madrid ghép chuỗi rồi dùng exec). cwd = backend vì metro.exe mở metrolink.db theo
    // đường dẫn tương đối.
    execFile(EXE, [start, end, mode, time], { cwd: __dirname, timeout: 10000 }, (error, stdout) => {
        if (error) return next(new HttpError(500, 'Lỗi thực thi lõi tìm đường: ' + error.message));
        try {
            res.json(JSON.parse(stdout));  // metro.exe chỉ in đúng một đối tượng JSON ra stdout
        } catch {
            next(new HttpError(500, 'Lõi tìm đường trả về dữ liệu không đúng JSON'));
        }
    });
});

// POST /api/register {username, password} — tạo tài khoản role 'user'
app.post('/api/register', async (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password)
        throw new HttpError(400, 'Cần nhập tên đăng nhập và mật khẩu');
    if (username.trim().length > 255) throw new HttpError(400, 'Tên đăng nhập quá dài');
    // bcrypt băm kèm muối ngẫu nhiên, 10 vòng; MySQL chỉ lưu chuỗi băm ($2b$...)
    const hash = await bcrypt.hash(password, 10);
    try {
        await db.query("INSERT INTO users (username, password, role) VALUES (?, ?, 'user')", [username.trim(), hash]);
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw new HttpError(400, 'Tên đăng nhập đã tồn tại!');
        throw err;
    }
    res.json({ success: true, message: 'Đăng ký thành công!' });
});

// POST /api/login {username, password} — trả token JWT hạn 1 ngày
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string')
        throw new HttpError(400, 'Cần nhập tên đăng nhập và mật khẩu');
    const [rows] = await db.query('SELECT id, username, password, role FROM users WHERE username = ?', [username.trim()]);
    // Cùng một thông báo cho "không có tài khoản" và "sai mật khẩu" để không lộ tên tài khoản nào tồn tại
    if (!rows.length || !(await bcrypt.compare(password, rows[0].password)))
        throw new HttpError(401, 'Sai tên đăng nhập hoặc mật khẩu!');
    const user = rows[0];
    const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '1d' });
    res.json({ success: true, token, role: user.role, username: user.username });
});

// ----- Middleware: mọi đường dẫn /api/admin/* yêu cầu token của admin -------------------
// Đây là lớp bảo vệ thật; ProtectedRoute ở frontend chỉ quyết định hiển thị màn hình nào.
app.use('/api/admin', (req, res, next) => {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Thiếu token đăng nhập');
    let payload;
    try {
        // verify kiểm tra chữ ký bằng khóa bí mật: ai sửa payload (ví dụ role) thì chữ ký không khớp
        payload = jwt.verify(token, JWT_SECRET);
    } catch {
        throw new HttpError(401, 'Token không hợp lệ hoặc đã hết hạn');
    }
    if (payload.role !== 'admin') throw new HttpError(403, 'Chỉ admin mới được dùng chức năng này');
    req.user = payload;
    next();
});

// POST /api/admin/station/status {stationId, status} — đóng (0) / mở (1) một nút
app.post('/api/admin/station/status', async (req, res) => {
    const { stationId, status } = req.body ?? {};
    if (!Number.isInteger(stationId)) throw new HttpError(400, 'stationId phải là số nguyên');
    if (status !== 0 && status !== 1) throw new HttpError(400, 'status phải là 0 hoặc 1');
    await writeBoth(async (conn) => {
        // affectedRows đếm số dòng KHỚP điều kiện (kể cả khi status đã đúng sẵn; changedRows mới
        // đếm dòng thật sự đổi), nên 0 nghĩa là không có nút này.
        const [r] = await conn.query('UPDATE tram SET status = ? WHERE node_id = ?', [status, stationId]);
        if (r.affectedRows === 0) throw new HttpError(404, `Không có nút ${stationId}`);
        await sqliteRun('UPDATE Tram SET status = ? WHERE node_id = ?', [status, stationId]);
    });
    res.json({ message: `Đã ${status ? 'mở' : 'đóng'} nút ${stationId}` });
});

// GET /api/admin/peak-hours — mọi khung giờ cao điểm
app.get('/api/admin/peak-hours', async (req, res) => {
    const [rows] = await db.query('SELECT * FROM khunggiocaodiem ORDER BY gio_bat_dau, id');
    res.json(rows);
});

// POST /api/admin/peak-hours {gio_bat_dau, gio_ket_thuc, he_so_luu_luong, thoi_gian_cho_tau}
app.post('/api/admin/peak-hours', async (req, res) => {
    const { gio_bat_dau, gio_ket_thuc, he_so_luu_luong, thoi_gian_cho_tau } = req.body ?? {};
    if (!TIME_RE.test(gio_bat_dau) || !TIME_RE.test(gio_ket_thuc)) throw new HttpError(400, 'Giờ phải có dạng HH:MM');
    // So chuỗi "HH:MM" cùng độ dài cho kết quả giống so thời gian
    if (gio_bat_dau >= gio_ket_thuc) throw new HttpError(400, 'Giờ bắt đầu phải nhỏ hơn giờ kết thúc');
    // Hệ số >= 1: heuristic của A* giả định tàu không chạy nhanh hơn bình thường; hệ số < 1
    // làm tàu "nhanh hơn" và A* có thể trả đường không tối ưu
    if (typeof he_so_luu_luong !== 'number' || !Number.isFinite(he_so_luu_luong) || he_so_luu_luong < 1)
        throw new HttpError(400, 'Hệ số lưu lượng phải là số >= 1');
    if (typeof thoi_gian_cho_tau !== 'number' || !Number.isFinite(thoi_gian_cho_tau) || thoi_gian_cho_tau < 0)
        throw new HttpError(400, 'Thời gian chờ phải là số >= 0');
    const values = [gio_bat_dau, gio_ket_thuc, he_so_luu_luong, thoi_gian_cho_tau];
    const id = await writeBoth(async (conn) => {
        const [r] = await conn.query('INSERT INTO khunggiocaodiem (gio_bat_dau, gio_ket_thuc, he_so_luu_luong, '
            + 'thoi_gian_cho_tau) VALUES (?, ?, ?, ?)', values);
        // Giữ id giống nhau ở hai bên: chèn vào SQLite với đúng insertId của MySQL, để xóa theo id
        // ở cả hai (cách "xóa theo giờ" của bản Madrid xóa nhầm khi có hai khung trùng giờ)
        await sqliteRun('INSERT INTO KhungGioCaoDiem (id, gio_bat_dau, gio_ket_thuc, he_so_luu_luong, '
            + 'thoi_gian_cho_tau) VALUES (?, ?, ?, ?, ?)', [r.insertId, ...values]);
        return r.insertId;
    });
    res.json({ success: true, message: 'Đã thêm khung giờ!', id });
});

// DELETE /api/admin/peak-hours/:id
app.delete('/api/admin/peak-hours/:id', async (req, res) => {
    if (!DIGITS_RE.test(req.params.id)) throw new HttpError(400, 'id phải là số');
    const id = Number(req.params.id);
    await writeBoth(async (conn) => {
        const [r] = await conn.query('DELETE FROM khunggiocaodiem WHERE id = ?', [id]);
        if (r.affectedRows === 0) throw new HttpError(404, `Không có khung giờ ${id}`);
        await sqliteRun('DELETE FROM KhungGioCaoDiem WHERE id = ?', [id]);
    });
    res.json({ success: true, message: 'Đã xóa khung giờ!' });
});

// Đường dẫn /api không tồn tại -> 404 dạng JSON (thay vì trang HTML mặc định của Express)
app.use('/api', (req, res) => res.status(404).json({ message: 'Không có API này' }));

// Xử lý lỗi chung. Express 5 tự chuyển lỗi của handler async tới đây.
// Mọi phản hồi lỗi đều có trường `message`.
app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Body không phải JSON hợp lệ' });
    const status = err.status || 500;
    if (status >= 500) console.error('❌', req.method, req.originalUrl, err.message);
    res.status(status).json({ message: status >= 500 && !(err instanceof HttpError) ? 'Lỗi máy chủ: ' + err.message : err.message });
});

// ----- Khởi động -------------------------------------------------------------------------
app.listen(Number(PORT), async () => {
    console.log(`Server is running on port ${PORT}...`);
    // Thử kết nối ngay lúc khởi động để lỗi cấu hình hiện ra sớm, rõ ràng
    try {
        const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM tram');
        console.log(`✅ MySQL ${DB_HOST}:${DB_PORT}/${DB_NAME}: ${n} nút`);
    } catch (err) {
        console.error(`❌ Không kết nối được MySQL (${err.code}): ${err.message}`);
    }
    try {
        const { count } = await sqliteGet('SELECT COUNT(*) AS count FROM KhungGioCaoDiem');
        console.log(`✅ DB đã có sẵn ${count} khung giờ cao điểm!`);
    } catch (err) {
        console.error('❌ Không đọc được metrolink.db:', err.message);
    }
}).on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `❌ Cổng ${PORT} đang bị chiếm. Đổi PORT trong .env hoặc dừng chương trình đó.` : err);
    process.exit(1);
});
