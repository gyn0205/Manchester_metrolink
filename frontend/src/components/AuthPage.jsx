import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, User, UserPlus, LogIn, Loader2 } from 'lucide-react';
import { login, register } from '../services/api';

const inputClass =
  'block w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 pl-10 text-sm outline-none focus:border-metro focus:bg-white focus:ring-1 focus:ring-metro';

/**
 * Trang đăng nhập / đăng ký (một form, hai chế độ).
 * Đăng nhập thành công: api.login lưu token, role, username vào localStorage; admin -> /admin, còn lại -> /user.
 * Đăng ký thành công: báo cho người dùng và chuyển về chế độ đăng nhập.
 */
export default function AuthPage() {
  const navigate = useNavigate();
  const [isLogin, setIsLogin] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const toggleMode = () => {
    setIsLogin(!isLogin);
    setUsername('');
    setPassword('');
    setError('');
    setNotice('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');
    try {
      if (isLogin) {
        const role = await login(username, password);
        navigate(role === 'admin' ? '/admin' : '/user');
      } else {
        await register(username, password);
        setIsLogin(true);
        setPassword('');
        setNotice('Đăng ký thành công, vui lòng đăng nhập!');
      }
    } catch (err) {
      setError(err.message);  // thông báo do máy chủ trả về, ví dụ "Sai tên đăng nhập hoặc mật khẩu!"
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="bg-slate-900 p-8 text-center text-white">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-metro text-slate-900">
            {isLogin ? <Lock className="h-8 w-8" /> : <UserPlus className="h-8 w-8" />}
          </div>
          <h1 className="text-2xl font-semibold">{isLogin ? 'Đăng nhập' : 'Tạo tài khoản'}</h1>
          <p className="mt-2 text-sm text-slate-400">Manchester Metrolink Routing</p>
        </div>

        <div className="p-8">
          {error && <p role="alert" className="mb-4 rounded border border-red-100 bg-red-50 p-3 text-sm text-red-600">{error}</p>}
          {notice && <p className="mb-4 rounded border border-green-100 bg-green-50 p-3 text-sm text-green-700">{notice}</p>}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="username" className="mb-1 block text-sm font-medium text-slate-700">Tên đăng nhập</label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input id="username" required autoComplete="username" value={username}
                  onChange={(e) => setUsername(e.target.value)} className={inputClass} />
              </div>
            </div>
            <div>
              <label htmlFor="password" className="mb-1 block text-sm font-medium text-slate-700">Mật khẩu</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input id="password" type="password" required autoComplete={isLogin ? 'current-password' : 'new-password'}
                  value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
              </div>
            </div>
            <button type="submit" disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-metro px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-metro-dark disabled:opacity-70">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : isLogin && <LogIn className="h-4 w-4" />}
              {isLogin ? 'Đăng nhập' : 'Đăng ký tài khoản'}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            {isLogin ? 'Chưa có tài khoản? ' : 'Đã có tài khoản? '}
            <button type="button" onClick={toggleMode} className="font-medium text-slate-900 underline underline-offset-4">
              {isLogin ? 'Đăng ký ngay' : 'Đăng nhập ngay'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
