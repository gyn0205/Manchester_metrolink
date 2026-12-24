# Manchester Metrolink Routing

Tìm lộ trình tối ưu giữa hai ga tram Manchester Metrolink bằng thuật toán A\*, có tính giờ cao điểm.

```text
data_pipeline/   Python: làm sạch dữ liệu GTFS, dựng đồ thị
database.sql     dữ liệu MySQL cho web
backend/         main.cpp (lõi A*), server.js (API), metrolink.db (SQLite cho lõi C++)
frontend/        giao diện React
```

## Cài đặt (chạy một lần)

Cần: Node.js ≥ 20.12, g++/gcc (MinGW-w64), MySQL 8. Các lệnh chạy trong PowerShell, từ thư mục gốc.

```powershell
# 1. Tạo database `metrolink`
cmd /c '"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p --default-character-set=utf8mb4 < database.sql'

# 2. Biên dịch lõi C++ và cài API
cd backend
gcc -c sqlite3.c -o sqlite3.o
g++ main.cpp sqlite3.o -o metro.exe -static
npm install
Copy-Item .env.example .env    # rồi điền DB_PASSWORD và JWT_SECRET

# 3. Cài giao diện
cd ../frontend
npm install
```

## Chạy

Bật dịch vụ MySQL, rồi mở hai terminal:

```powershell
cd backend;  node server.js    # API: http://localhost:3000
cd frontend; npm run dev       # Web: http://localhost:5173
```

Tạo admin: đăng ký trên web, chạy lệnh SQL dưới đây, rồi đăng nhập lại.

```sql
UPDATE metrolink.users SET role = 'admin' WHERE username = '<tên>';
```

## Kiểm thử (trong `backend/`)

| Lệnh | Kiểm tra |
|---|---|
| `python evaluate.py` | A\* so với Dijkstra |
| `python compare_cpp.py` | Lõi C++ so với bản Python |
| `node thu_api.js` | Các API (cần server đang chạy) |
| `node check_sync.js` | MySQL và SQLite có khớp nhau |

## Dựng lại dữ liệu (không bắt buộc)

```powershell
python -m pip install pandas ipykernel nbconvert
cd data_pipeline
curl.exe -L -o tfgm.zip "https://odata.tfgm.com/opendata/downloads/TfGMgtfsnew.zip"
Expand-Archive tfgm.zip -DestinationPath raw_data -Force; Remove-Item tfgm.zip
```

Chạy lần lượt `data_cleaner.ipynb` và `database_builder.ipynb`, sau đó import lại `database.sql` và khởi động lại server.

Contains Transport for Greater Manchester data. Bản đồ nền © OpenStreetMap contributors.
