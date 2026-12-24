import { useEffect } from 'react';
import { CheckCircle2, XCircle, X } from 'lucide-react';

/** Chồng thông báo ở góc dưới phải. toasts: [{id, type: 'success' | 'error', message}]. */
export function ToastContainer({ toasts, removeToast }) {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2" aria-live="polite">
      {toasts.map((toast) => <ToastItem key={toast.id} toast={toast} removeToast={removeToast} />)}
    </div>
  );
}

function ToastItem({ toast, removeToast }) {
  // Tự biến mất sau 3 giây. Hàm dọn dẹp hủy hẹn giờ khi thông báo bị đóng sớm (bấm X),
  // để không gọi removeToast cho một thông báo đã không còn.
  useEffect(() => {
    const timer = setTimeout(() => removeToast(toast.id), 3000);
    return () => clearTimeout(timer);
  }, [toast.id, removeToast]);

  const ok = toast.type === 'success';
  return (
    <div role="status" className={`flex min-w-[300px] items-center gap-3 rounded-xl px-5 py-4 text-white shadow-2xl ${ok ? 'bg-green-600' : 'bg-red-600'}`}>
      {ok ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <XCircle className="h-5 w-5 shrink-0" />}
      <div className="flex-1">
        <p className="text-sm font-bold">{ok ? 'Thành công!' : 'Lỗi!'}</p>
        <p className="text-xs text-white/85">{toast.message}</p>
      </div>
      <button onClick={() => removeToast(toast.id)} aria-label="Đóng thông báo" className="text-white/60 hover:text-white">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
