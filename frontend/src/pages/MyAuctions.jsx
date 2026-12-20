import { useEffect, useState } from 'react';
import { RefreshCw, Upload, AlertCircle, CheckCircle2, Clock3, X } from 'lucide-react';
import client from '../api/client';

const labels = {
  PENDING: 'Đang chờ duyệt',
  PROCESSING: 'Đang tự động xét duyệt',
  AUTO_APPROVED: 'Đã duyệt (Tự động)',
  PENDING_REVIEW: 'Đang chờ Admin duyệt',
  APPROVED: 'Đã duyệt',
  NEEDS_REVISION: 'Cần chỉnh sửa',
  REJECTED: 'Từ chối',
};

function moderationColors(status) {
  if (status === 'APPROVED' || status === 'AUTO_APPROVED') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-900';
  }
  if (status === 'REJECTED') {
    return 'border-red-200 bg-red-50 text-red-900';
  }
  return 'border-amber-200 bg-amber-50 text-amber-950';
}

export default function MyAuctions() {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', description: '', category_id: '' });
  const [keptImages, setKeptImages] = useState([]);
  const [newFiles, setNewFiles] = useState([]); // [{ file, preview }]
  const [categories, setCategories] = useState([]);
  const [schedule, setSchedule] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const refresh = () =>
    client
      .get('/auctions/my')
      .then((r) => setItems(r.data))
      .catch(() => setError('Không tải được danh sách phiên đấu giá.'));

  useEffect(() => {
    refresh();
    client
      .get('/auctions/categories')
      .then((r) => setCategories(r.data))
      .catch(() => {});
  }, []);

  // Auto-poll while any auction is waiting or being auto-moderated
  useEffect(() => {
    const hasPending = items.some((i) => i.moderation_status === 'PENDING' || i.moderation_status === 'PROCESSING');
    if (!hasPending) return;
    const timer = setInterval(() => {
      refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [items]);

  // Cleanup object URLs when unmounting or replacing newFiles
  useEffect(() => {
    return () => {
      newFiles.forEach((entry) => URL.revokeObjectURL(entry.preview));
    };
  }, [newFiles]);

  const clearNewFiles = () => {
    newFiles.forEach((entry) => URL.revokeObjectURL(entry.preview));
    setNewFiles([]);
  };

  const beginEdit = (item) => {
    setEditing(item.id);
    setError('');
    setSuccess('');
    clearNewFiles();
    setKeptImages(item.images || []);
    setForm({
      name: item.product_name || '',
      description: item.description || '',
      category_id: item.category_id || '',
    });
  };

  const removeKeptImage = (imageId) => {
    setKeptImages((prev) => prev.filter((img) => img.id !== imageId));
  };

  const handleAddFiles = (e) => {
    const picked = Array.from(e.target.files || []);
    if (!picked.length) return;
    const entries = picked.map((file) => ({
      file,
      preview: URL.createObjectURL(file),
    }));
    setNewFiles((prev) => [...prev, ...entries]);
    e.target.value = '';
  };

  const removeNewFile = (index) => {
    setNewFiles((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.preview);
      return prev.filter((_, i) => i !== index);
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (keptImages.length + newFiles.length === 0) {
      setError('Vật phẩm cần có ít nhất 1 hình ảnh (giữ ảnh cũ hoặc tải thêm ảnh mới).');
      return;
    }

    const body = new FormData();
    body.append('name', form.name);
    body.append('description', form.description);
    body.append('category_id', form.category_id);
    keptImages.forEach((img) => body.append('keep_image_ids', img.id));
    newFiles.forEach((entry) => body.append('files', entry.file));

    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await client.post(`/auctions/my/${editing}/resubmit`, body, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      clearNewFiles();
      setEditing(null);
      setSuccess('Đã lưu chỉnh sửa và gửi lại phiên để tự động xét duyệt.');
      await refresh();
    } catch (e2) {
      setError(e2.response?.data?.detail || 'Không thể gửi lại phiên đấu giá.');
    } finally {
      setBusy(false);
    }
  };

  const confirmSchedule = async (item) => {
    const body = new FormData();
    body.append('start_time', schedule[item.id]?.start_time || '');
    body.append('end_time', schedule[item.id]?.end_time || '');
    try {
      await client.post(`/auctions/my/${item.id}/confirm-schedule`, body);
      await refresh();
    } catch (e) {
      setError(e.response?.data?.detail || 'Không thể xác nhận lịch mới.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8 border-b border-borderline pb-6">
        <div className="text-[10px] font-bold uppercase tracking-[.2em] text-gold-dark">Khu vực người bán</div>
        <h1 className="mt-2 font-serif text-3xl font-bold text-charcoal">Phiên đấu giá của tôi</h1>
        <p className="mt-2 text-sm text-muted">Theo dõi kết quả xét duyệt và chỉnh sửa nội dung, hình ảnh gửi lại.</p>
      </div>

      {error && (
        <div className="mb-5 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle size={18} />
          {error}
        </div>
      )}

      {success && (
        <div className="mb-5 flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 size={18} />
          {success}
        </div>
      )}

      <div className="space-y-4">
        {items.map((item) => (
          <article key={item.id} className="rounded-sm border border-borderline bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                {item.images?.[0]?.url && (
                  <img
                    src={item.images[0].url}
                    alt={item.product_name}
                    className="h-16 w-16 shrink-0 rounded-sm border border-borderline object-cover"
                  />
                )}
                <div>
                  <h2 className="font-serif text-xl font-semibold">{item.product_name}</h2>
                  <p className="mt-1 text-xs text-muted">Mã phiên {item.id}</p>
                </div>
              </div>
              <span className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${moderationColors(item.moderation_status)}`}>
                {labels[item.moderation_status] || 'Đang chờ duyệt'}
              </span>
            </div>

            {(item.moderation_reason || item.moderation_recommendations?.length > 0) && (
              <div className={`mt-4 rounded border p-4 text-sm ${moderationColors(item.moderation_status)}`}>
                <div className="font-semibold">Phản hồi kiểm duyệt</div>
                {item.moderation_reason && <p className="mt-1">{item.moderation_reason}</p>}
                {item.moderation_recommendations?.map((tip, i) => (
                  <p key={i} className="mt-1">
                    • {tip}
                  </p>
                ))}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
              <span className="inline-flex items-center gap-1">
                <Clock3 size={14} />
                Bắt đầu dự kiến: {item.start_time}
              </span>
              {['NEEDS_REVISION', 'PENDING_REVIEW'].includes(item.moderation_status) && (
                <button
                  onClick={() => beginEdit(item)}
                  className="inline-flex items-center gap-2 border border-gold px-4 py-2 font-semibold text-mahogany hover:bg-[#FAF7F2]"
                >
                  <RefreshCw size={15} />
                  Chỉnh sửa & gửi duyệt lại
                </button>
              )}
            </div>

            {item.moderation_schedule_confirmation && (
              <div className="mt-4 rounded border border-amber-300 bg-amber-50 p-4">
                <p className="text-sm font-semibold">Giờ bắt đầu cũ đã qua. Chọn lịch mới để xác nhận.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    type="datetime-local"
                    onChange={(e) =>
                      setSchedule({ ...schedule, [item.id]: { ...schedule[item.id], start_time: e.target.value } })
                    }
                    className="border px-2 py-2 text-xs"
                  />
                  <input
                    type="datetime-local"
                    onChange={(e) =>
                      setSchedule({ ...schedule, [item.id]: { ...schedule[item.id], end_time: e.target.value } })
                    }
                    className="border px-2 py-2 text-xs"
                  />
                  <button
                    onClick={() => confirmSchedule(item)}
                    className="bg-mahogany px-3 py-2 text-xs font-semibold text-white"
                  >
                    Xác nhận lịch mới
                  </button>
                </div>
              </div>
            )}

            {editing === item.id && (
              <form onSubmit={submit} className="mt-5 space-y-4 border-t border-borderline pt-5">
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted">
                    Tên vật phẩm
                  </label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Tên vật phẩm"
                    className="w-full border border-borderline px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted">
                    Mô tả chi tiết
                  </label>
                  <textarea
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Mô tả"
                    rows={4}
                    className="w-full border border-borderline px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted">
                    Danh mục
                  </label>
                  <select
                    required
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                    className="w-full border border-borderline px-3 py-2 text-sm"
                  >
                    <option value="">Chọn danh mục</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Hình ảnh hiện có + ảnh mới thêm */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                      Hình ảnh sản phẩm ({keptImages.length + newFiles.length}/10)
                    </span>
                    <span className="text-[11px] text-muted">
                      Ảnh cũ được giữ nguyên; bấm × để xóa ảnh sai hoặc tải thêm ảnh mới
                    </span>
                  </div>

                  {(keptImages.length > 0 || newFiles.length > 0) && (
                    <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
                      {keptImages.map((img, idx) => (
                        <div
                          key={img.id}
                          className="group relative aspect-square overflow-hidden rounded-sm border border-borderline bg-stone-100"
                        >
                          <img src={img.url} alt={`Ảnh ${idx + 1}`} className="h-full w-full object-cover" />
                          {idx === 0 && (
                            <span className="absolute bottom-1 left-1 rounded bg-mahogany/85 px-1.5 py-0.5 text-[9px] font-semibold text-gold">
                              Ảnh bìa
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeKeptImage(img.id)}
                            title="Xóa ảnh này"
                            className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white hover:bg-red-700"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}

                      {newFiles.map((entry, idx) => (
                        <div
                          key={`new-${idx}`}
                          className="group relative aspect-square overflow-hidden rounded-sm border border-gold/60 bg-stone-100"
                        >
                          <img src={entry.preview} alt={`Ảnh mới ${idx + 1}`} className="h-full w-full object-cover" />
                          <span className="absolute bottom-1 left-1 rounded bg-emerald-800/90 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                            Mới
                          </span>
                          <button
                            type="button"
                            onClick={() => removeNewFile(idx)}
                            title="Bỏ ảnh mới này"
                            className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white hover:bg-red-700"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <label className="flex cursor-pointer items-center justify-center gap-2 border border-dashed border-borderline p-3 text-sm text-charcoal hover:border-gold hover:bg-[#FAF7F2]">
                    <Upload size={16} />
                    <span>Thêm ảnh mới (JPEG, PNG, WebP)</span>
                    <input
                      multiple
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handleAddFiles}
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <button
                    disabled={busy}
                    className="bg-mahogany px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {busy ? 'Đang lưu & gửi duyệt…' : 'Lưu & gửi lại xét duyệt'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearNewFiles();
                      setEditing(null);
                    }}
                    className="border border-borderline px-4 py-2 text-sm"
                  >
                    Đóng
                  </button>
                </div>
              </form>
            )}
          </article>
        ))}
        {!items.length && (
          <div className="rounded border border-borderline bg-white p-10 text-center text-sm text-muted">
            Bạn chưa tạo phiên đấu giá nào.
          </div>
        )}
      </div>
    </div>
  );
}
