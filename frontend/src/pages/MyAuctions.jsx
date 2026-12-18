import { useEffect, useState } from 'react';
import { RefreshCw, Upload, AlertCircle, Clock3 } from 'lucide-react';
import client from '../api/client';

const labels = {
  PENDING: 'Đang chờ kiểm duyệt', PROCESSING: 'AI đang kiểm duyệt', AUTO_APPROVED: 'Đã được tự động phê duyệt',
  PENDING_REVIEW: 'Đang chờ Admin kiểm duyệt', APPROVED: 'Đã được Admin phê duyệt',
  NEEDS_REVISION: 'Cần chỉnh sửa', REJECTED: 'Không được phê duyệt',
};

export default function MyAuctions() {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', description: '', category_id: '' });
  const [files, setFiles] = useState([]);
  const [categories, setCategories] = useState([]);
  const [schedule, setSchedule] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = () => client.get('/auctions/my').then(r => setItems(r.data)).catch(() => setError('Không tải được danh sách phiên đấu giá.'));
  useEffect(() => { refresh(); client.get('/auctions/categories').then(r => setCategories(r.data)).catch(() => {}); }, []);

  const beginEdit = item => {
    setEditing(item.id); setError(''); setFiles([]);
    setForm({ name: item.product_name, description: item.description || '', category_id: item.category_id || '' });
  };

  const submit = async e => {
    e.preventDefault();
    if (!files.length) { setError('Chọn ảnh mới để gửi lại toàn bộ bộ ảnh kiểm duyệt.'); return; }
    const body = new FormData();
    Object.entries(form).forEach(([key, value]) => body.append(key, value));
    files.forEach(file => body.append('files', file));
    setBusy(true); setError('');
    try {
      await client.post(`/auctions/my/${editing}/resubmit`, body, { headers: { 'Content-Type': 'multipart/form-data' } });
      setEditing(null); await refresh();
    } catch (e2) { setError(e2.response?.data?.detail || 'Không thể gửi lại phiên đấu giá.'); }
    finally { setBusy(false); }
  };

  const confirmSchedule = async item => {
    const body = new FormData(); body.append('start_time', schedule[item.id]?.start_time || ''); body.append('end_time', schedule[item.id]?.end_time || '');
    try { await client.post(`/auctions/my/${item.id}/confirm-schedule`, body); await refresh(); }
    catch (e) { setError(e.response?.data?.detail || 'Không thể xác nhận lịch mới.'); }
  };

  return <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
    <div className="mb-8 border-b border-borderline pb-6"><div className="text-[10px] font-bold uppercase tracking-[.2em] text-gold-dark">Khu vực người bán</div><h1 className="mt-2 font-serif text-3xl font-bold text-charcoal">Phiên đấu giá của tôi</h1><p className="mt-2 text-sm text-muted">Theo dõi kết quả kiểm duyệt và gửi lại nội dung đã chỉnh sửa.</p></div>
    {error && <div className="mb-5 flex gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertCircle size={18} />{error}</div>}
    <div className="space-y-4">{items.map(item => <article key={item.id} className="rounded-sm border border-borderline bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="font-serif text-xl font-semibold">{item.product_name}</h2><p className="mt-1 text-xs text-muted">Mã phiên {item.id}</p></div><span className="rounded-full bg-[#F5F0E7] px-3 py-1.5 text-xs font-semibold text-mahogany">{labels[item.moderation_status] || 'Đang chờ kiểm duyệt'}</span></div>
      {(item.moderation_reason || item.moderation_recommendations?.length > 0) && <div className="mt-4 rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><div className="font-semibold">Phản hồi kiểm duyệt</div>{item.moderation_reason && <p className="mt-1">{item.moderation_reason}</p>}{item.moderation_recommendations?.map((tip, i) => <p key={i} className="mt-1">• {tip}</p>)}</div>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted"><span className="inline-flex items-center gap-1"><Clock3 size={14} />Bắt đầu dự kiến: {item.start_time}</span>{['NEEDS_REVISION', 'PENDING_REVIEW'].includes(item.moderation_status) && <button onClick={() => beginEdit(item)} className="inline-flex items-center gap-2 border border-gold px-4 py-2 font-semibold text-mahogany hover:bg-[#FAF7F2]"><RefreshCw size={15} />Chỉnh sửa & gửi duyệt lại</button>}</div>
      {item.moderation_schedule_confirmation && <div className="mt-4 rounded border border-amber-300 bg-amber-50 p-4"><p className="text-sm font-semibold">Giờ bắt đầu cũ đã qua. Chọn lịch mới để xác nhận.</p><div className="mt-3 flex flex-wrap gap-2"><input type="datetime-local" onChange={e => setSchedule({ ...schedule, [item.id]: { ...schedule[item.id], start_time: e.target.value } })} className="border px-2 py-2 text-xs" /><input type="datetime-local" onChange={e => setSchedule({ ...schedule, [item.id]: { ...schedule[item.id], end_time: e.target.value } })} className="border px-2 py-2 text-xs" /><button onClick={() => confirmSchedule(item)} className="bg-mahogany px-3 py-2 text-xs font-semibold text-white">Xác nhận lịch mới</button></div></div>}
      {editing === item.id && <form onSubmit={submit} className="mt-5 space-y-3 border-t border-borderline pt-5">
        <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Tên vật phẩm" className="w-full border border-borderline px-3 py-2 text-sm" />
        <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Mô tả" rows={4} className="w-full border border-borderline px-3 py-2 text-sm" />
        <select required value={form.category_id} onChange={e => setForm({ ...form, category_id: e.target.value })} className="w-full border border-borderline px-3 py-2 text-sm"><option value="">Chọn danh mục</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <label className="flex cursor-pointer items-center gap-2 border border-dashed border-borderline p-3 text-sm"><Upload size={16} /> Tải toàn bộ ảnh mới (JPEG, PNG, WebP)<input required multiple type="file" accept="image/jpeg,image/png,image/webp" className="ml-auto max-w-[220px] text-xs" onChange={e => setFiles(Array.from(e.target.files || []))} /></label>
        <div className="flex gap-2"><button disabled={busy} className="bg-mahogany px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Đang gửi…' : 'Gửi lại kiểm duyệt'}</button><button type="button" onClick={() => setEditing(null)} className="border border-borderline px-4 py-2 text-sm">Đóng</button></div>
      </form>}
    </article>)}{!items.length && <div className="rounded border border-borderline bg-white p-10 text-center text-sm text-muted">Bạn chưa tạo phiên đấu giá nào.</div>}</div>
  </div>;
}
