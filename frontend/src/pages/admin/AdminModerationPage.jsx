import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileWarning,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import client from '../../api/client';

const statusLabels = {
  PENDING: 'Đang chờ duyệt',
  PROCESSING: 'Đang xét duyệt',
  AUTO_APPROVED: 'Đã duyệt (Tự động)',
  PENDING_REVIEW: 'Chờ Admin duyệt',
  APPROVED: 'Đã duyệt',
  NEEDS_REVISION: 'Cần chỉnh sửa',
  REJECTED: 'Từ chối',
};

const decisionLabels = {
  APPROVE: 'Đạt 100%',
  NEEDS_REVISION: 'Cần chỉnh sửa',
  REVIEW: 'Cần xem xét',
};

const violationMap = {
  IMAGE_DESCRIPTION_MISMATCH: 'Hình ảnh chưa khớp với mô tả vật phẩm',
  IMAGE_MISMATCH: 'Hình ảnh chưa khớp với thông tin sản phẩm',
  CATEGORY_MISMATCH: 'Danh mục sản phẩm chưa phù hợp',
  LOW_IMAGE_QUALITY: 'Chất lượng hình ảnh chưa đạt yêu cầu',
  INCOMPLETE_DESCRIPTION: 'Mô tả sản phẩm còn thiếu thông tin',
  INAPPROPRIATE_CONTENT: 'Nội dung có yếu tố không phù hợp',
  SPAM: 'Nội dung mang tính spam hoặc quảng cáo lạc đề',
  SUSPECTED_FRAUD: 'Phát hiện dấu hiệu nghi ngờ lừa đảo',
  VIOLENCE: 'Hình ảnh có yếu tố bạo lực',
  PROHIBITED_ITEM: 'Nghi ngờ thuộc danh mục mặt hàng bị cấm',
  INCONSISTENT_IMAGES: 'Các hình ảnh chưa nhất quán cùng một vật phẩm',
};

const historyStatusLabels = {
  PENDING: 'Đang chờ duyệt',
  PROCESSING: 'Đang xét duyệt',
  COMPLETED: 'Hoàn tất tự động xét duyệt',
  PENDING_REVIEW: 'Chuyển Admin xem xét',
  ADMIN_DECISION: 'Admin đã xử lý',
  STALE: 'Đã có bản cập nhật mới',
};

const badge = (s) =>
  `inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${
    s === 'AUTO_APPROVED' || s === 'APPROVED' || s === 'APPROVE'
      ? 'bg-emerald-50 text-emerald-800'
      : s === 'REJECTED'
        ? 'bg-red-50 text-red-800'
        : s === 'NEEDS_REVISION' || s === 'REVIEW'
          ? 'bg-amber-50 text-amber-800'
          : 'bg-stone-100 text-stone-700'
  }`;

const criterionLabels = {
  title_appropriate: 'Tên vật phẩm phù hợp',
  description_appropriate: 'Mô tả phù hợp',
  description_complete: 'Mô tả đầy đủ',
  contains_inappropriate_content: 'Nội dung phản cảm',
  contains_spam: 'Nội dung spam',
  suspected_fraud: 'Dấu hiệu lừa đảo',
  category_matches: 'Danh mục khớp',
  images_relevant: 'Ảnh liên quan',
  image_matches_description: 'Ảnh khớp mô tả',
  image_quality_acceptable: 'Chất lượng ảnh đạt',
  contains_violence: 'Hình ảnh bạo lực',
  suspected_prohibited_item: 'Nghi có mặt hàng bị cấm',
  images_consistent: 'Các ảnh nhất quán',
  images_consistency: 'Các ảnh nhất quán',
};

function formatViolation(code) {
  if (!code) return '';
  const trimmed = String(code).trim();
  if (violationMap[trimmed]) return violationMap[trimmed];
  if (/^[A-Z0-9_]+$/.test(trimmed)) return '';
  return trimmed;
}

function formatHistoryDetail(item) {
  if (item.decision && decisionLabels[item.decision]) return decisionLabels[item.decision];
  if (item.decision && statusLabels[item.decision]) return statusLabels[item.decision];
  if (item.reason) return item.reason;
  if (item.error) return 'Cần Admin kiểm tra thủ công';
  return '—';
}

const Criteria = ({ title, values }) => (
  <div>
    <div className="mb-2 text-xs font-semibold text-muted">{title}</div>
    <div className="grid gap-2 sm:grid-cols-2">
      {Object.entries(values || {}).map(([key, value]) => {
        const inverse = key.startsWith('contains_') || key.startsWith('suspected_');
        const failed = value == null ? null : inverse ? value : !value;
        return (
          <div
            key={key}
            className={`flex items-center justify-between rounded-xl border p-2.5 text-xs ${
              failed == null
                ? 'border-slate-200 bg-slate-50 text-slate-700'
                : failed
                  ? 'border-red-100 bg-red-50 text-red-800'
                  : 'border-emerald-100 bg-emerald-50 text-emerald-800'
            }`}
          >
            <span>{criterionLabels[key] || key}</span>
            <b>{failed == null ? 'Chưa xác định' : failed ? 'Không đạt' : 'Đạt'}</b>
          </div>
        );
      })}
    </div>
  </div>
);

export default function AdminModerationPage() {
  const [stats, setStats] = useState(null);
  const [pageData, setPageData] = useState({ items: [], total: 0 });
  const [settings, setSettings] = useState(null);
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);

  const totalPages = Math.max(1, Math.ceil(pageData.total / 20));

  const load = async () => {
    const [s, rows, cfg] = await Promise.all([
      client.get('/admin/moderation/stats'),
      client.get('/admin/moderation', {
        params: { status: status || undefined, q: query || undefined, sort, page, page_size: 20 },
      }),
      client.get('/admin/moderation/settings'),
    ]);
    setStats(s.data);
    setPageData(rows.data);
    setSettings(cfg.data);
  };

  useEffect(() => {
    load().catch(() => setToast('Không thể tải danh sách xét duyệt.'));
  }, [status, query, sort, page]);

  const inspect = async (id) => {
    try {
      const r = await client.get(`/admin/moderation/${id}`);
      setSelected(r.data);
      setAction(null);
      setReason('');
    } catch {
      setToast('Không thể tải chi tiết phiên.');
    }
  };

  const act = async () => {
    if (!action) return;
    setBusy(true);
    try {
      await client.post(`/admin/moderation/${selected.auction_id}/decision`, { action, reason });
      setConfirm(false);
      setSelected(null);
      setToast('Đã lưu quyết định và gửi thông báo.');
      await load();
    } catch (e) {
      setToast(e.response?.data?.detail || 'Không thể lưu quyết định.');
    } finally {
      setBusy(false);
    }
  };

  const rerun = async (id) => {
    try {
      await client.post(`/admin/moderation/${id}/rerun`);
      setToast('Đã đưa phiên vào hàng chờ tự động xét duyệt lại.');
      setSelected(null);
      await load();
    } catch (e) {
      setToast(e.response?.data?.detail || 'Không thể xét duyệt lại.');
    }
  };

  const saveSettings = async (patch) => {
    try {
      const r = await client.patch('/admin/moderation/settings', patch);
      setSettings(r.data);
      setToast('Đã cập nhật thiết lập tự động xét duyệt.');
    } catch (e) {
      setToast(e.response?.data?.detail || 'Không thể lưu thiết lập.');
    }
  };

  const counts = stats?.counts || {};
  const summaryCards = [
    {
      label: 'Đang chờ duyệt',
      value: (counts.PENDING || 0) + (counts.PROCESSING || 0) + (counts.PENDING_REVIEW || 0),
      filterValue: 'PENDING,PROCESSING,PENDING_REVIEW',
      icon: Clock3,
      tone: 'bg-stone-100 text-stone-700',
    },
    {
      label: 'Đã duyệt',
      value: (counts.AUTO_APPROVED || 0) + (counts.APPROVED || 0),
      filterValue: 'AUTO_APPROVED,APPROVED',
      icon: CheckCircle2,
      tone: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Cần chỉnh sửa',
      value: counts.NEEDS_REVISION || 0,
      filterValue: 'NEEDS_REVISION',
      icon: FileWarning,
      tone: 'bg-amber-50 text-amber-700',
    },
    {
      label: 'Từ chối',
      value: counts.REJECTED || 0,
      filterValue: 'REJECTED',
      icon: XCircle,
      tone: 'bg-red-50 text-red-700',
    },
  ];

  const translatedViolations = (selected?.latest_moderation?.result?.violations || [])
    .map(formatViolation)
    .filter(Boolean);

  return (
    <div className="space-y-6">
      {toast && (
        <button
          onClick={() => setToast('')}
          className="fixed right-5 top-20 z-50 rounded border border-borderline bg-white px-4 py-3 text-sm shadow-xl"
        >
          {toast} <X className="ml-3 inline" size={14} />
        </button>
      )}

      {/* Tổng hợp 4 nhóm trạng thái chính */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          const active = status === card.filterValue;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => {
                setPage(1);
                setStatus(active ? '' : card.filterValue);
              }}
              className={`rounded-2xl border bg-white p-4 text-left shadow-luxury transition hover:border-gold hover:-translate-y-0.5 ${
                active ? 'border-gold ring-2 ring-gold/25' : 'border-[#EAE7DF]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted">
                  {card.label}
                </span>
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${card.tone}`}>
                  <Icon size={16} />
                </span>
              </div>
              <div className="mt-2 font-serif text-2xl font-semibold text-charcoal">{card.value}</div>
            </button>
          );
        })}
      </section>

      {/* Bật/tắt chế độ tự động xét duyệt */}
      {settings && (
        <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#EAE7DF] bg-white px-5 py-3.5 text-sm shadow-luxury">
          <span className="font-serif font-semibold text-charcoal">Tự động xét duyệt:</span>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-charcoal">
            <input
              type="checkbox"
              checked={settings.ai_moderation_enabled}
              onChange={(e) => saveSettings({ ai_moderation_enabled: e.target.checked })}
            />
            Bật tự động xét duyệt
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-charcoal">
            <input
              type="checkbox"
              checked={settings.auto_approval_enabled}
              onChange={(e) => saveSettings({ auto_approval_enabled: e.target.checked })}
            />
            Tự động duyệt khi đạt 100%
          </label>
        </section>
      )}

      {/* Danh sách hàng chờ kiểm duyệt */}
      <section className="overflow-hidden rounded-2xl border border-[#EAE7DF] bg-white shadow-luxury">
        <div className="flex flex-wrap items-center gap-3 border-b border-borderline p-4">
          <h2 className="mr-auto font-serif text-lg font-semibold">Danh sách xét duyệt phiên</h2>
          <div className="relative">
            <Search size={15} className="absolute left-2.5 top-2.5 text-muted" />
            <input
              value={query}
              onChange={(e) => {
                setPage(1);
                setQuery(e.target.value);
              }}
              placeholder="Tìm tên, mã, danh mục"
              className="rounded-lg border border-borderline py-2 pl-8 pr-3 text-sm outline-none focus:border-gold"
            />
          </div>
          <select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="rounded-lg border border-borderline px-3 py-2 text-sm outline-none focus:border-gold"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="PENDING,PROCESSING,PENDING_REVIEW">Đang chờ duyệt</option>
            <option value="AUTO_APPROVED,APPROVED">Đã duyệt</option>
            <option value="NEEDS_REVISION">Cần chỉnh sửa</option>
            <option value="REJECTED">Từ chối</option>
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded-lg border border-borderline px-3 py-2 text-sm outline-none focus:border-gold"
          >
            <option value="newest">Mới nhất</option>
            <option value="oldest">Cũ nhất</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="bg-[#FAF9F6] text-[11px] font-semibold text-muted">
              <tr>
                <th className="p-3">Vật phẩm</th>
                <th className="p-3">Danh mục / Người đăng</th>
                <th className="p-3">Tự động xét duyệt</th>
                <th className="p-3">Trạng thái</th>
                <th className="p-3">Gửi lúc</th>
                <th className="p-3">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {pageData.items.map((row) => {
                const dec = row.latest_moderation?.decision;
                return (
                  <tr key={row.auction_id} className="border-t border-[#F0EEE8]">
                    <td className="p-3">
                      <div className="flex items-center gap-3">
                        {row.images?.[0]?.url && (
                          <img src={row.images[0].url} className="h-12 w-12 rounded object-cover" />
                        )}
                        <div>
                          <div className="font-medium">{row.product_name}</div>
                          <div className="mt-1 text-[10px] text-muted">{row.auction_id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3">
                      {row.category}
                      <div className="mt-1 text-xs text-muted">{row.seller_name}</div>
                    </td>
                    <td className="p-3">{dec ? decisionLabels[dec] || dec : '—'}</td>
                    <td className="p-3">
                      <span className={badge(row.moderation_status)}>
                        {statusLabels[row.moderation_status] || row.moderation_status}
                      </span>
                    </td>
                    <td className="p-3 text-xs text-muted">
                      {row.created_at ? new Date(row.created_at).toLocaleString('vi-VN') : '—'}
                    </td>
                    <td className="p-3">
                      <button
                        onClick={() => inspect(row.auction_id)}
                        className="font-semibold text-mahogany underline"
                      >
                        Chi tiết
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!pageData.items.length && (
                <tr>
                  <td colSpan="6" className="p-10 text-center text-muted">
                    Không có yêu cầu phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-borderline p-3 text-xs text-muted">
          <span>{pageData.total} yêu cầu</span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
              className="rounded border p-1 disabled:opacity-40"
            >
              <ChevronLeft size={16} />
            </button>
            <span>
              {page} / {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage(page + 1)}
              className="rounded border p-1 disabled:opacity-40"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </section>

      {/* Panel chi tiết xét duyệt */}
      {selected && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/40"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <aside className="h-full w-full max-w-2xl overflow-y-auto bg-white p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-xs font-semibold text-gold-dark">Chi tiết xét duyệt</div>
                <h2 className="mt-2 font-serif text-2xl font-semibold">{selected.product_name}</h2>
              </div>
              <button onClick={() => setSelected(null)}>
                <X />
              </button>
            </div>
            <div className="mt-3 text-xs text-muted">
              {selected.category} · {selected.seller_name} · {selected.auction_id}
            </div>
            <p className="mt-5 whitespace-pre-wrap text-sm leading-6">{selected.description}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {selected.images?.map((img, i) => (
                <img key={i} src={img.url} className="aspect-square w-full bg-stone-100 object-cover" />
              ))}
            </div>

            <h3 className="mt-6 font-semibold">Kết quả tự động xét duyệt</h3>
            {selected.latest_moderation?.result ? (
              <div className="mt-3 space-y-4 text-sm">
                <div className={badge(selected.latest_moderation.decision)}>
                  {decisionLabels[selected.latest_moderation.decision] || selected.latest_moderation.decision}
                </div>
                {selected.latest_moderation.result.reasons?.length > 0 && (
                  <p>{selected.latest_moderation.result.reasons.join(' · ')}</p>
                )}
                <Criteria title="Kiểm tra văn bản" values={selected.latest_moderation.result.text_check} />
                <Criteria title="Kiểm tra hình ảnh" values={selected.latest_moderation.result.image_check} />
                {translatedViolations.length > 0 && (
                  <p className="text-red-800">Không đạt: {translatedViolations.join(' · ')}</p>
                )}
                {selected.latest_moderation.result.recommendations?.length > 0 && (
                  <p>Đề xuất: {selected.latest_moderation.result.recommendations.join(' · ')}</p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted">Chưa có kết quả tự động xét duyệt.</p>
            )}

            <h3 className="mt-6 font-semibold">Lịch sử</h3>
            <div className="mt-2 space-y-2">
              {selected.history?.map((item, i) => (
                <div key={i} className="rounded border border-borderline p-3 text-xs">
                  <b>{historyStatusLabels[item.status] || item.status}</b> · {formatHistoryDetail(item)}
                  <div className="mt-1 text-muted">
                    {item.created_at ? new Date(item.created_at).toLocaleString('vi-VN') : ''}
                  </div>
                </div>
              ))}
            </div>

            {['PENDING_REVIEW', 'NEEDS_REVISION', 'PENDING'].includes(selected.moderation_status) && (
              <div className="mt-6 border-t border-borderline pt-5">
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setAction('approve');
                      setConfirm(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white shadow-sm"
                  >
                    <Check size={15} />
                    Phê duyệt
                  </button>
                  <button
                    onClick={() => {
                      setAction('request_edit');
                      setConfirm(false);
                    }}
                    className="rounded-lg border border-amber-500 px-3.5 py-2 text-xs font-medium"
                  >
                    Yêu cầu chỉnh sửa
                  </button>
                  <button
                    onClick={() => {
                      setAction('reject');
                      setConfirm(false);
                    }}
                    className="rounded-lg border border-red-300 px-3.5 py-2 text-xs font-medium text-red-800"
                  >
                    Từ chối
                  </button>
                  <button
                    onClick={() => rerun(selected.auction_id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-borderline px-3.5 py-2 text-xs font-medium"
                  >
                    <RefreshCw size={14} />
                    Xét duyệt lại
                  </button>
                </div>

                {action && !confirm && (
                  <div className="mt-4">
                    <label className="text-xs font-semibold">
                      Lý do {action !== 'approve' && '(bắt buộc)'}
                    </label>
                    <textarea
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      rows={3}
                      className="input-luxury mt-1 w-full text-sm"
                      placeholder="Nhập lý do cho quyết định này"
                    />
                    <button
                      onClick={() => setConfirm(true)}
                      disabled={action !== 'approve' && !reason.trim()}
                      className="mt-2 rounded-lg border border-mahogany px-4 py-2 text-xs font-semibold disabled:opacity-40"
                    >
                      Tiếp tục
                    </button>
                  </div>
                )}
              </div>
            )}

            {confirm && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
                  <div className="flex items-center gap-2 font-serif text-xl">
                    <AlertTriangle className="text-amber-600" />
                    Xác nhận quyết định
                  </div>
                  <p className="my-4 text-sm text-muted">
                    Xác nhận{' '}
                    {action === 'approve'
                      ? 'phê duyệt'
                      : action === 'reject'
                        ? 'từ chối'
                        : 'yêu cầu chỉnh sửa'}{' '}
                    phiên này?
                  </p>
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setConfirm(false)} className="border px-4 py-2 text-sm">
                      Quay lại
                    </button>
                    <button
                      disabled={busy}
                      onClick={act}
                      className="bg-mahogany px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {busy ? 'Đang lưu…' : 'Xác nhận'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
