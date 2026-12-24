import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Mọi yêu cầu /api/... chuyển tới server.js. Frontend chỉ gọi đường dẫn tương đối, nên trình
    // duyệt thấy mọi thứ cùng một nguồn (localhost:5173): không cần CORS, và cổng backend chỉ
    // ghi ở một chỗ này.
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
})
