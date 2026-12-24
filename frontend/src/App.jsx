import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import UserDashboard from './UserDashboard';
import AdminDashboard from './components/Admin/AdminDashboard';
import AuthPage from './components/AuthPage';
import { getAuth } from './services/api';

/**
 * Chặn màn hình theo trạng thái đăng nhập đọc từ localStorage:
 * chưa có token -> /auth; cần admin mà role khác admin -> /user.
 *
 * Lưu ý: đây chỉ là quyết định HIỂN THỊ màn hình nào. localStorage do người dùng tự sửa được,
 * nên lớp bảo vệ dữ liệu thật là middleware kiểm tra token của server.js cho /api/admin.
 */
function ProtectedRoute({ children, requireAdmin = false }) {
  const { token, role } = getAuth();
  if (!token) return <Navigate to="/auth" replace />;
  if (requireAdmin && role !== 'admin') return <Navigate to="/user" replace />;
  return children;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/user" element={<ProtectedRoute><UserDashboard /></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute requireAdmin><AdminDashboard /></ProtectedRoute>} />
        {/* "/" và mọi đường dẫn lạ -> trang tìm đường (ProtectedRoute sẽ chuyển về /auth nếu chưa đăng nhập) */}
        <Route path="*" element={<Navigate to="/user" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
