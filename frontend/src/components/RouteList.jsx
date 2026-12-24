/**
 * Danh sách từng ga của lộ trình, đọc theo hợp đồng JSON của metro.exe:
 *   step_time    giây của chặng TỚI ga này
 *   is_transfer  chặng tới ga này là đổi tuyến
 *   arrival_time giây tích lũy từ lúc khởi hành
 * Một lần đổi tuyến = hai phần tử liên tiếp cùng tên ga, phần tử sau có is_transfer = true.
 */
export default function RouteList({ result }) {
  if (!result?.path) return null;
  const { path } = result;
  const transfers = path.filter((step) => step.is_transfer).length;

  return (
    <div className="mt-8 border-t border-dashed border-slate-200 pt-6">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Lộ trình chi tiết</h3>
      <div className="mb-6 flex gap-2 text-xs font-bold">
        <span className="rounded-full bg-metro/20 px-3 py-1 text-slate-900">⏱ {Math.round(result.total_time / 60)} phút</span>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
          {transfers ? `${transfers} lần đổi tuyến` : 'Đi thẳng'}
        </span>
      </div>

      <ul>
        {path.map((step, index) => {
          const isEnd = index === path.length - 1;
          const isEdge = index === 0 || isEnd;  // ga đầu, ga cuối in đậm hơn
          const next = path[index + 1];
          return (
            // Dùng chỉ số làm key: tên ga lặp lại ở điểm đổi tuyến nên không duy nhất
            <li key={index} className="relative pb-6 pl-8 text-sm">
              {/* Vạch nối tới ga sau; nét đứt màu cam nếu chặng sau là đổi tuyến */}
              {!isEnd && (
                <div className={`absolute left-[4.5px] top-[14px] h-full w-[2px] ${next.is_transfer ? 'border-l-2 border-dashed border-orange-400' : 'bg-slate-200'}`} />
              )}
              <div className={`absolute left-0 top-1 h-2.5 w-2.5 rounded-full ${step.is_transfer ? 'bg-orange-500' : 'bg-slate-800'}`} />
              <div className="flex items-start justify-between">
                <div>
                  <div className={isEdge ? 'font-bold text-slate-900' : 'text-slate-600'}>{step.name}</div>
                  {/* Ở Metrolink các tuyến dùng chung sân ga: đổi tuyến là CHỜ chuyến sau, không phải đi bộ */}
                  {next?.is_transfer && (
                    <div className="mt-1 text-[11px] font-bold text-orange-600">
                      Chờ đổi tuyến ({Math.round(next.step_time / 60)} phút)
                    </div>
                  )}
                </div>
                {index > 0 && (
                  <div className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                    +{Math.round(step.arrival_time / 60)}'
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
