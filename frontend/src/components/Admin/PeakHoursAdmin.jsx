import { useState, useEffect, useCallback } from 'react';
import { Clock, Plus, Trash2, AlertTriangle } from 'lucide-react';
import { getPeakHours, addPeakHour, deletePeakHour } from '../../services/api';

const EMPTY_FORM = { gio_bat_dau: '', gio_ket_thuc: '', he_so_luu_luong: '1.5', thoi_gian_cho_tau: '300' };

/**
 * Kiểm tra form trước khi gửi, đúng các điều kiện server.js kiểm tra lại ở phía máy chủ
 * (kiểm tra ở đây để người dùng thấy lỗi ngay; máy chủ vẫn kiểm tra vì ai cũng gọi thẳng API được).
 * Trả chuỗi lỗi, hoặc '' nếu hợp lệ.
 */
function validatePeak({ gio_bat_dau, gio_ket_thuc, he_so_luu_luong, thoi_gian_cho_tau }) {
  if (!gio_bat_dau || !gio_ket_thuc) return 'Cần nhập đủ giờ bắt đầu và giờ kết thúc';
  if (gio_bat_dau >= gio_ket_thuc) return 'Giờ bắt đầu phải nhỏ hơn giờ kết thúc';
  // Hệ số >= 1: heuristic của A* giả định tàu không nhanh hơn bình thường
  if (!(Number(he_so_luu_luong) >= 1)) return 'Hệ số lưu lượng phải là số từ 1 trở lên';
  if (thoi_gian_cho_tau === '' || !(Number(thoi_gian_cho_tau) >= 0)) return 'Giây chờ thêm phải là số từ 0 trở lên';
  return '';
}

/** Thêm, xem, xóa khung giờ cao điểm. Thay đổi có hiệu lực ngay ở lần tìm đường kế tiếp. */
export default function PeakHoursAdmin({ notify }) {
  const [peaks, setPeaks] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [toDelete, setToDelete] = useState(null);  // khung giờ đang chờ xác nhận xóa, null = hộp xác nhận đóng

  // Tải lại danh sách; lỗi (ví dụ 403 nếu tài khoản không phải admin) hiện thành thông báo
  const load = useCallback(() => getPeakHours().then(setPeaks, (err) => notify('error', err.message)), [notify]);

  useEffect(() => { load(); }, [load]);

  const update = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    const problem = validatePeak(form);
    setFormError(problem);
    if (problem) return;  // sai thì báo ngay, không gửi
    try {
      // Ô nhập của trình duyệt luôn trả chuỗi; máy chủ yêu cầu kiểu số
      await addPeakHour({ ...form, he_so_luu_luong: Number(form.he_so_luu_luong), thoi_gian_cho_tau: Number(form.thoi_gian_cho_tau) });
      notify('success', `Đã thêm khung ${form.gio_bat_dau} – ${form.gio_ket_thuc}`);
      setForm(EMPTY_FORM);
      load();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const confirmDelete = async () => {
    const peak = toDelete;
    setToDelete(null);
    try {
      await deletePeakHour(peak.id);
      notify('success', `Đã xóa khung ${peak.gio_bat_dau} – ${peak.gio_ket_thuc}`);
    } catch (err) {
      notify('error', err.message);
    }
    load();
  };

  const inputClass = 'rounded border border-slate-300 p-2 outline-none focus:ring-2 focus:ring-metro';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-slate-800">
        <Clock className="h-5 w-5" /> Khung giờ cao điểm
      </h2>
      <p className="mb-4 text-sm text-slate-500">
        Trong khung giờ, thời gian chạy tàu nhân với hệ số lưu lượng và mỗi lần đổi tuyến chờ thêm số giây đã đặt.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mb-6 flex flex-wrap items-end gap-4 rounded-lg border border-slate-100 bg-slate-50 p-4">
        <label className="text-xs font-semibold text-slate-500">Từ giờ
          <input type="time" className={`${inputClass} mt-1 block`} value={form.gio_bat_dau} onChange={update('gio_bat_dau')} />
        </label>
        <label className="text-xs font-semibold text-slate-500">Đến giờ
          <input type="time" className={`${inputClass} mt-1 block`} value={form.gio_ket_thuc} onChange={update('gio_ket_thuc')} />
        </label>
        <label className="text-xs font-semibold text-slate-500">Hệ số lưu lượng
          <input type="number" step="0.1" min="1" className={`${inputClass} mt-1 block w-28`} value={form.he_so_luu_luong} onChange={update('he_so_luu_luong')} />
        </label>
        <label className="text-xs font-semibold text-slate-500">Chờ thêm khi đổi tuyến (giây)
          <input type="number" min="0" className={`${inputClass} mt-1 block w-32`} value={form.thoi_gian_cho_tau} onChange={update('thoi_gian_cho_tau')} />
        </label>
        <button type="submit" className="flex items-center gap-2 rounded-lg bg-metro px-4 py-2.5 font-semibold text-slate-900 hover:bg-metro-dark">
          <Plus className="h-4 w-4" /> Thêm
        </button>
        {formError && <p role="alert" className="w-full text-sm text-red-600">{formError}</p>}
      </form>

      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-sm uppercase tracking-wider text-slate-500">
            <th className="p-3">Khung giờ</th>
            <th className="p-3">Hệ số lưu lượng</th>
            <th className="p-3">Chờ thêm khi đổi tuyến</th>
            <th className="p-3 text-right">Xóa</th>
          </tr>
        </thead>
        <tbody>
          {peaks.map((p) => (
            <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
              <td className="p-3 font-bold text-slate-700">{p.gio_bat_dau} – {p.gio_ket_thuc}</td>
              <td className="p-3 font-medium text-red-600">× {Number(p.he_so_luu_luong)}</td>
              <td className="p-3 font-medium text-orange-600">+ {Number(p.thoi_gian_cho_tau)} giây</td>
              <td className="p-3 text-right">
                <button onClick={() => setToDelete(p)} aria-label={`Xóa khung ${p.gio_bat_dau} – ${p.gio_ket_thuc}`}
                  className="p-1 text-slate-400 hover:text-red-600">
                  <Trash2 className="inline h-5 w-5" />
                </button>
              </td>
            </tr>
          ))}
          {!peaks.length && (
            <tr><td colSpan="4" className="p-4 text-center italic text-slate-500">Chưa có khung giờ cao điểm nào.</td></tr>
          )}
        </tbody>
      </table>

      {/* Hộp xác nhận xóa: chỉ gọi API khi người dùng bấm "Xóa" */}
      {toDelete && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="mx-4 w-full max-w-sm rounded-xl bg-white p-6 shadow-2xl">
            <h3 id="confirm-title" className="mb-4 flex items-center gap-3 text-lg font-bold text-slate-800">
              <AlertTriangle className="h-6 w-6 text-red-600" /> Xác nhận xóa
            </h3>
            <p className="mb-6 text-sm text-slate-600">Xóa khung giờ {toDelete.gio_bat_dau} – {toDelete.gio_ket_thuc}? Không thể hoàn tác.</p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setToDelete(null)} className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200">Hủy</button>
              <button onClick={confirmDelete} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Xóa</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
