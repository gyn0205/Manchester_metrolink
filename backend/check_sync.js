// =====================================================================================
// check_sync.js — kiểm tra MySQL và SQLite có đồng bộ không
//
// So hai thứ mà trang Admin ghi vào cả hai CSDL:
//   1. status của từng nút (bảng tram / Tram)
//   2. danh sách khung giờ cao điểm, theo id và bốn trường (khunggiocaodiem / KhungGioCaoDiem)
// In "ĐỒNG BỘ" hoặc liệt kê từng chỗ lệch. Mã thoát 0 = đồng bộ, 1 = lệch.
//
// Chạy:  cd backend && node check_sync.js
// =====================================================================================
const path = require('path');
const mysql = require('mysql2/promise');
const sqlite3 = require('sqlite3');

try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* dùng biến môi trường có sẵn */ }
const env = process.env;

function sqliteAll(file, sql) {
    return new Promise((resolve, reject) => {
        const db = new sqlite3.Database(file, sqlite3.OPEN_READONLY, (err) => err && reject(err));
        db.all(sql, (err, rows) => { db.close(); err ? reject(err) : resolve(rows); });
    });
}

async function main() {
    const my = await mysql.createConnection({
        host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 3306), user: env.DB_USER || 'root',
        password: env.DB_PASSWORD || '', database: env.DB_NAME || 'metrolink',
    });
    const [myNodes] = await my.query('SELECT node_id, status FROM tram');
    const [myPeaks] = await my.query('SELECT id, gio_bat_dau, gio_ket_thuc, he_so_luu_luong, thoi_gian_cho_tau FROM khunggiocaodiem');
    await my.end();
    const file = path.join(__dirname, 'metrolink.db');
    const liteNodes = await sqliteAll(file, 'SELECT node_id, status FROM Tram');
    const litePeaks = await sqliteAll(file, 'SELECT id, gio_bat_dau, gio_ket_thuc, he_so_luu_luong, thoi_gian_cho_tau FROM KhungGioCaoDiem');

    const problems = [];

    // 1. status của nút
    const liteStatus = new Map(liteNodes.map((n) => [n.node_id, Number(n.status)]));
    for (const n of myNodes) {
        if (!liteStatus.has(n.node_id)) problems.push(`Nút ${n.node_id} có ở MySQL nhưng không có ở SQLite`);
        else if (liteStatus.get(n.node_id) !== Number(n.status))
            problems.push(`Nút ${n.node_id}: MySQL status=${n.status}, SQLite status=${liteStatus.get(n.node_id)}`);
        liteStatus.delete(n.node_id);
    }
    for (const id of liteStatus.keys()) problems.push(`Nút ${id} có ở SQLite nhưng không có ở MySQL`);

    // 2. khung giờ: so theo id; số thực so có dung sai vì cột FLOAT của MySQL lưu 1.3 thành 1.2999999...
    const close = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-4;
    const litePeak = new Map(litePeaks.map((p) => [p.id, p]));
    for (const p of myPeaks) {
        const q = litePeak.get(p.id);
        if (!q) problems.push(`Khung giờ id=${p.id} (${p.gio_bat_dau}-${p.gio_ket_thuc}) chỉ có ở MySQL`);
        else if (p.gio_bat_dau !== q.gio_bat_dau || p.gio_ket_thuc !== q.gio_ket_thuc
                 || !close(p.he_so_luu_luong, q.he_so_luu_luong) || !close(p.thoi_gian_cho_tau, q.thoi_gian_cho_tau))
            problems.push(`Khung giờ id=${p.id} khác nhau: MySQL ${JSON.stringify(p)} / SQLite ${JSON.stringify(q)}`);
        litePeak.delete(p.id);
    }
    for (const q of litePeak.values()) problems.push(`Khung giờ id=${q.id} (${q.gio_bat_dau}-${q.gio_ket_thuc}) chỉ có ở SQLite`);

    const open = myNodes.filter((n) => Number(n.status) === 1).length;
    console.log(`MySQL: ${myNodes.length} nút (${open} đang mở), ${myPeaks.length} khung giờ | `
        + `SQLite: ${liteNodes.length} nút, ${litePeaks.length} khung giờ`);
    if (problems.length) {
        problems.forEach((p) => console.log('  LỆCH:', p));
        process.exitCode = 1;
    } else {
        console.log('ĐỒNG BỘ');
    }
}

main().catch((err) => { console.error('❌', err.message); process.exitCode = 1; });
