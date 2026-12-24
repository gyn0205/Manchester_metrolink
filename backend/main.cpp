// =====================================================================================
// metro.exe — lõi tìm đường A* phụ thuộc thời gian cho mạng tram Manchester Metrolink
//
// Cách dùng (phải chạy trong thư mục chứa metrolink.db, tức là backend/):
//     metro.exe <node_id ga đi> <node_id ga đến> <chế độ> [HH:MM]
//         chế độ 1 = nhanh nhất, 2 = ít đổi tuyến nhất; thiếu giờ thì coi là 00:00
//
// stdout: ĐÚNG MỘT đối tượng JSON (server.js đưa toàn bộ stdout vào JSON.parse):
//     {"status": "success", "total_time": <giây>, "path": [{"name", "lat", "lon",
//      "step_time", "is_transfer", "arrival_time"}, ...]}
//     {"status": "error", "message": "..."}
// stderr: thông tin gỡ lỗi (không bao giờ in ra stdout).
//
// Thuật toán giống hệt evaluate.py (bản Python dùng làm chuẩn; compare_cpp.py đối chiếu
// hai bản trên mọi cặp ga). Xem docstring của evaluate.py cho mô hình đồ thị.
//
// Biên dịch:   gcc -c sqlite3.c -o sqlite3.o      (một lần)
//              g++ main.cpp sqlite3.o -o metro.exe
// =====================================================================================
#include <algorithm>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <queue>
#include <string>
#include <unordered_map>
#include <vector>

#include "sqlite3.h"

using namespace std;

const double TRANSFER_TIME = 300.0;       // giây chờ chuyến sau khi đổi tuyến
const double TRANSFER_PENALTY = 10000.0;  // chế độ 2: phạt mỗi lần đổi tuyến (lớn hơn mọi số chặng)
const double EARTH_RADIUS = 6371000.0;    // mét
// Vận tốc giả định của heuristic (m/s). Phải >= vận tốc đường thẳng lớn nhất trong dữ liệu
// (14,12 m/s, Whitefield -> Radcliffe; evaluate.py in giá trị này) thì A* mới tối ưu.
const double MAX_SPEED = 20.0;
const double PI = 3.14159265358979323846;  // tự khai báo vì M_PI không có khi dùng -std=c++17
const double INF = 1e18;

// Một nút của đồ thị = một cặp (ga, tuyến). Các nút cùng ga có cùng name, lat, lon.
struct Node {
    int id;
    string name;
    double lat, lon;
};

// Cạnh có hướng đi ra từ một nút.
struct Edge {
    int to;            // nút đến
    double weight;     // giây (thời gian chạy tàu, hoặc TRANSFER_TIME nếu là cạnh đổi tuyến)
    bool is_transfer;  // true = đổi tuyến tại cùng một ga
};

// Phần tử trong hàng đợi ưu tiên của A*.
struct AStarNode {
    int id;
    double f_score;  // g + h: thứ tự lấy ra khỏi hàng đợi
    double g_score;  // chi phí lúc đẩy vào, để nhận ra phần tử lỗi thời
    // priority_queue mặc định đưa phần tử LỚN nhất ra trước; dùng greater<AStarNode> cùng
    // toán tử > này để phần tử có f_score NHỎ nhất ra trước.
    bool operator>(const AStarNode& other) const { return f_score > other.f_score; }
};

// Một khung giờ cao điểm, đọc từ bảng KhungGioCaoDiem.
struct PeakHour {
    int start_sec, end_sec;  // giây tính từ nửa đêm
    double multiplier;       // hệ số lưu lượng: nhân vào thời gian chạy tàu (>= 1)
    double extra_wait;       // giây chờ thêm khi đổi tuyến
};

unordered_map<int, Node> graph_nodes;          // node_id -> nút (chỉ nút đang mở, status = 1)
unordered_map<int, vector<Edge>> adj_list;     // node_id -> danh sách cạnh đi ra
vector<PeakHour> peak_hours;

// "HH:MM" -> giây tính từ nửa đêm. Sai định dạng thì trả 0, không làm chương trình sập.
int parseTime(const string& s) {
    if (s.size() < 5 || s[2] != ':' || !isdigit(s[0]) || !isdigit(s[1]) || !isdigit(s[3]) || !isdigit(s[4]))
        return 0;
    int h = stoi(s.substr(0, 2)), m = stoi(s.substr(3, 2));
    if (h > 23 || m > 59) return 0;
    return h * 3600 + m * 60;
}

double toRadians(double degree) { return degree * PI / 180.0; }

// Heuristic: thời gian đi đường thẳng (Haversine) từ u tới target với vận tốc MAX_SPEED.
// Không bao giờ lớn hơn thời gian thật -> chấp nhận được -> A* trả về đường tối ưu.
double heuristic(int u, int target) {
    const Node& a = graph_nodes[u];
    const Node& b = graph_nodes[target];
    double lat1 = toRadians(a.lat), lon1 = toRadians(a.lon);
    double lat2 = toRadians(b.lat), lon2 = toRadians(b.lon);
    double dLat = lat2 - lat1, dLon = lon2 - lon1;
    double h = sin(dLat / 2) * sin(dLat / 2) + cos(lat1) * cos(lat2) * sin(dLon / 2) * sin(dLon / 2);
    return EARTH_RADIUS * 2 * atan2(sqrt(h), sqrt(1 - h)) / MAX_SPEED;
}

// Tra khung giờ chứa thời điểm second_of_day: trả (hệ số, giây chờ) của khung đầu tiên khớp,
// ngoài mọi khung thì (1, 0). Dùng chung cho vòng A* và bước truy vết.
pair<double, double> peakAt(int second_of_day) {
    for (const auto& ph : peak_hours)
        if (second_of_day >= ph.start_sec && second_of_day <= ph.end_sec) return {ph.multiplier, ph.extra_wait};
    return {1.0, 0.0};
}

// Thoát ký tự đặc biệt để tên ga luôn là chuỗi JSON hợp lệ.
string jsonEscape(const string& s) {
    string out;
    for (char c : s) {
        if (c == '"' || c == '\\') out += '\\';
        out += c;
    }
    return out;
}

void printError(const string& message) {
    cout << "{\"status\": \"error\", \"message\": \"" << jsonEscape(message) << "\"}";
}

// Đọc ba bảng từ metrolink.db và dựng đồ thị. Dùng đúng các câu truy vấn của evaluate.py.
void loadGraph(const char* db_path) {
    sqlite3* db = nullptr;
    // Mở CHỈ ĐỌC: nếu chạy sai thư mục, sqlite3_open thường sẽ lặng lẽ tạo một file rỗng;
    // ở đây việc mở thất bại, đồ thị rỗng và mọi truy vấn trả "Not found".
    if (sqlite3_open_v2(db_path, &db, SQLITE_OPEN_READONLY, nullptr) != SQLITE_OK) {
        cerr << "Khong mo duoc " << db_path << ": " << sqlite3_errmsg(db) << "\n";
        sqlite3_close(db);
        return;
    }
    sqlite3_stmt* stmt = nullptr;

    // 1. Khung giờ cao điểm
    if (sqlite3_prepare_v2(db, "SELECT gio_bat_dau, gio_ket_thuc, he_so_luu_luong, thoi_gian_cho_tau "
                               "FROM KhungGioCaoDiem;", -1, &stmt, nullptr) == SQLITE_OK) {
        while (sqlite3_step(stmt) == SQLITE_ROW) {
            const char* t_start = (const char*)sqlite3_column_text(stmt, 0);
            const char* t_end = (const char*)sqlite3_column_text(stmt, 1);
            peak_hours.push_back({parseTime(t_start ? t_start : ""), parseTime(t_end ? t_end : ""),
                                  sqlite3_column_double(stmt, 2), sqlite3_column_double(stmt, 3)});
        }
        sqlite3_finalize(stmt);
    }

    // 2. Nút: chỉ nút đang mở. Trang Admin đóng ga bằng cách đặt status = 0.
    if (sqlite3_prepare_v2(db, "SELECT node_id, stop_name, stop_lat, stop_lon FROM Tram WHERE status = 1;",
                           -1, &stmt, nullptr) == SQLITE_OK) {
        while (sqlite3_step(stmt) == SQLITE_ROW) {
            int id = sqlite3_column_int(stmt, 0);
            graph_nodes[id] = {id, (const char*)sqlite3_column_text(stmt, 1),
                               sqlite3_column_double(stmt, 2), sqlite3_column_double(stmt, 3)};
        }
        sqlite3_finalize(stmt);
    }

    // 3. Cạnh chạy tàu: gộp theo (u, v); chỉ giữ cạnh có cả hai đầu đang mở,
    //    nên đóng một nút là bỏ luôn mọi cạnh nối với nó.
    int train_edges = 0;
    if (sqlite3_prepare_v2(db, "SELECT u, v, MIN(travel_time) FROM Ket_Noi GROUP BY u, v;",
                           -1, &stmt, nullptr) == SQLITE_OK) {
        while (sqlite3_step(stmt) == SQLITE_ROW) {
            int u = sqlite3_column_int(stmt, 0), v = sqlite3_column_int(stmt, 1);
            if (graph_nodes.count(u) && graph_nodes.count(v)) {
                adj_list[u].push_back({v, sqlite3_column_double(stmt, 2), false});
                train_edges++;
            }
        }
        sqlite3_finalize(stmt);
    }
    sqlite3_close(db);

    // 4. Cạnh đổi tuyến: hai nút khác nhau mà cùng tên ga thì nối với nhau (cả hai chiều).
    //    Gom nút theo tên trước để không phải so mọi cặp trong toàn đồ thị.
    unordered_map<string, vector<int>> by_name;
    for (const auto& p : graph_nodes) by_name[p.second.name].push_back(p.first);
    int transfer_edges = 0;
    for (const auto& station : by_name)
        for (int u : station.second)
            for (int v : station.second)
                if (u != v) {
                    adj_list[u].push_back({v, TRANSFER_TIME, true});
                    transfer_edges++;
                }

    cerr << "Do thi: " << graph_nodes.size() << " nut, " << train_edges << " canh chay tau, "
         << transfer_edges << " canh doi tuyen, " << peak_hours.size() << " khung gio cao diem\n";
}

// A* nhiều nguồn, chi phí phụ thuộc thời gian. In kết quả JSON ra stdout.
void findPathAStar(int start_id, int goal_id, int mode, int start_time_sec) {
    if (!graph_nodes.count(start_id) || !graph_nodes.count(goal_id)) {
        printError("Not found");
        return;
    }
    const string goal_name = graph_nodes[goal_id].name;
    const string start_name = graph_nodes[start_id].name;

    // Chế độ 2 đo chi phí bằng số chặng và điểm phạt, còn heuristic đo bằng giây -> không còn
    // chấp nhận được. Dùng h = 0 (tức Dijkstra) để chế độ 2 vẫn cho kết quả tối ưu.
    auto h = [&](int n) { return mode == 2 ? 0.0 : heuristic(n, goal_id); };

    unordered_map<int, double> g_score;  // chi phí tốt nhất đã biết theo chế độ đang dùng
    unordered_map<int, double> t_score;  // thời gian thật (giây) theo đường tốt nhất đó
    unordered_map<int, int> came_from;   // nút trước trên đường tốt nhất
    priority_queue<AStarNode, vector<AStarNode>, greater<AStarNode>> open_set;

    for (const auto& p : graph_nodes) g_score[p.first] = INF;
    // Hành khách được lên bất kỳ tuyến nào tại ga xuất phát mà không mất thời gian đổi tuyến
    // -> mọi nút cùng tên ga đi đều là điểm bắt đầu với g = 0.
    for (const auto& p : graph_nodes) {
        if (p.second.name == start_name) {
            g_score[p.first] = 0;
            t_score[p.first] = 0;
            open_set.push({p.first, h(p.first), 0});
        }
    }

    while (!open_set.empty()) {
        AStarNode top = open_set.top();
        open_set.pop();
        int u = top.id;

        // Kiểm tra đích lúc LẤY RA khỏi hàng đợi: lúc này chi phí tới u đã chốt.
        // Đích là bất kỳ nút nào cùng tên ga đến (đến ga trên tuyến nào cũng được).
        if (graph_nodes[u].name == goal_name) {
            // Truy vết: lần ngược came_from tới nút không có came_from. Nút đó là nút xuất phát
            // thật sự; nó có thể khác start_id vì có nhiều nút xuất phát.
            struct Step { int id; double step_time; bool is_transfer; };
            vector<Step> steps;
            int curr = u;
            while (came_from.count(curr)) {
                int prev = came_from[curr];
                // Thời gian thật của chặng prev -> curr: hệ số tra theo thời điểm tới prev
                // (đúng như lúc mở rộng prev trong vòng A*), cộng giây chờ nếu là đổi tuyến.
                pair<double, double> peak = peakAt((start_time_sec + (int)t_score[prev]) % 86400);
                Step step = {curr, 0, false};
                for (const Edge& e : adj_list[prev]) {
                    if (e.to == curr) {
                        step.step_time = e.weight * peak.first + (e.is_transfer ? peak.second : 0);
                        step.is_transfer = e.is_transfer;
                        break;
                    }
                }
                steps.push_back(step);
                curr = prev;
            }
            steps.push_back({curr, 0, false});  // nút xuất phát, chặng 0 giây
            reverse(steps.begin(), steps.end());

            double total = 0;
            for (const Step& s : steps) total += s.step_time;

            cout << "{\"status\": \"success\",\"total_time\": " << total << ",\"path\": [";
            double arrival = 0;  // giây tích lũy từ lúc khởi hành
            for (size_t i = 0; i < steps.size(); ++i) {
                const Node& n = graph_nodes[steps[i].id];
                arrival += steps[i].step_time;
                if (i > 0) cout << ",";  // dấu phẩy giữa các phần tử, không có sau phần tử cuối
                cout << "{\"name\": \"" << jsonEscape(n.name) << "\","
                     << "\"lat\": " << n.lat << ","
                     << "\"lon\": " << n.lon << ","
                     << "\"step_time\": " << steps[i].step_time << ","
                     << "\"is_transfer\": " << (steps[i].is_transfer ? "true" : "false") << ","
                     << "\"arrival_time\": " << arrival << "}";
            }
            cout << "]}";
            return;
        }

        // Phần tử lỗi thời: đã có đường rẻ hơn tới u được đẩy vào sau -> bỏ qua.
        if (top.g_score > g_score[u]) continue;

        // Hệ số và giây chờ tra theo thời điểm hành khách TỚI nút u (không theo giờ khởi hành).
        pair<double, double> peak = peakAt((start_time_sec + (int)t_score[u]) % 86400);
        double mult = peak.first, wait = peak.second;

        for (const Edge& e : adj_list[u]) {
            double seconds = e.weight * mult + (e.is_transfer ? wait : 0);  // thời gian thật của cạnh
            // Chế độ 1: chi phí = thời gian thật. Chế độ 2: mỗi chặng tàu 1 điểm (nhân hệ số),
            // mỗi lần đổi tuyến 10.000 điểm -> tối thiểu số lần đổi tuyến trước, rồi số chặng.
            double cost = (mode == 2) ? (e.is_transfer ? TRANSFER_PENALTY + wait : 1.0 * mult) : seconds;
            if (g_score[u] + cost < g_score[e.to]) {
                g_score[e.to] = g_score[u] + cost;
                t_score[e.to] = t_score[u] + seconds;
                came_from[e.to] = u;
                open_set.push({e.to, g_score[e.to] + h(e.to), g_score[e.to]});
            }
        }
    }
    printError("Not found");  // hàng đợi rỗng mà chưa tới ga đích
}

int main(int argc, char* argv[]) {
    if (argc < 4) {
        cerr << "Cach dung: metro.exe <nut di> <nut den> <che do 1|2> [HH:MM]\n";
        return 1;
    }
    int start, goal, mode;
    try {
        start = stoi(argv[1]);
        goal = stoi(argv[2]);
        mode = stoi(argv[3]);
    } catch (...) {  // tham số không phải số: báo lỗi JSON thay vì để chương trình sập
        printError("Invalid arguments");
        return 1;
    }
    int start_time_sec = (argc >= 5) ? parseTime(argv[4]) : 0;  // thiếu giờ -> 00:00
    cerr << "Tham so: " << start << " " << goal << " " << mode << " " << start_time_sec << "\n";

    // In số thực đủ chữ số (mặc định chỉ 6 chữ số có nghĩa, làm tọa độ mất độ chính xác)
    cout << setprecision(10);
    loadGraph("metrolink.db");
    findPathAStar(start, goal, mode, start_time_sec);
    return 0;
}
