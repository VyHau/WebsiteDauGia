import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Download, Eye, LoaderCircle, Pencil, Plus, RefreshCw, Search, ShieldOff, Trash2, X } from 'lucide-react';
import { useParams, useSearchParams } from 'react-router-dom';
import { createAdminNotification, createCategory, deleteCategory, getAdminRecord, getAdminResource, resolveDispute, setAccountStatus, updateCategory } from '../../api/admin';

const MODULES = {
  users: { title: 'Người dùng', subtitle: 'Hồ sơ và trạng thái tài khoản', columns: [['full_name','Họ và tên'],['username','Username'],['email','Email'],['verification_status','Xác minh'],['is_active','Tài khoản'],['role_names','Vai trò']], statuses: { UNVERIFIED: 'Chưa xác minh', VERIFIED: 'Đã xác minh', REJECTED: 'Từ chối' }, sort: 'created_at' },
  categories: { title: 'Danh mục', subtitle: 'Quản lý danh mục vật phẩm', columns: [['name','Tên danh mục'],['description','Mô tả'],['product_count','Số vật phẩm']] },
  products: { title: 'Vật phẩm', subtitle: 'Thông tin vật phẩm và danh mục', columns: [['cover_image','Ảnh'],['name','Tên vật phẩm'],['category_name','Danh mục'],['condition','Tình trạng'],['status','Trạng thái'],['origin','Xuất xứ'],['image_count','Ảnh']], statuses: { AVAILABLE:'Có thể đăng bán', IN_AUCTION:'Đang đấu giá', SOLD:'Đã bán' } },
  auctions: { title: 'Phiên đấu giá', subtitle: 'Theo dõi trạng thái và giá phiên', columns: [['product_name','Vật phẩm'],['seller_name','Người bán'],['current_price','Giá hiện tại'],['start_price','Giá khởi điểm'],['status','Trạng thái'],['start_time','Bắt đầu'],['end_time','Kết thúc'],['bid_count','Lượt giá']], statuses: { PENDING:'Chờ bắt đầu', SCHEDULED:'Đã lên lịch', ACTIVE:'Đang diễn ra', ENDED:'Đã kết thúc', FAILED:'Thất bại', CANCELLED:'Đã hủy', REJECTED:'Từ chối' }, sort: 'end_time' },
  bids: { title: 'Lượt trả giá', subtitle: 'Lịch sử bất biến của các lượt trả giá', columns: [['product_name','Vật phẩm'],['bidder_name','Người đặt giá'],['bid_amount','Mức giá'],['bid_time','Thời gian']], sort: 'bid_time' },
  orders: { title: 'Đơn hàng', subtitle: 'Theo dõi giao nhận và hoàn tất đơn', columns: [['buyer_name','Người mua'],['seller_name','Người bán'],['product_name','Vật phẩm'],['total_amount','Tổng tiền'],['status','Trạng thái'],['shipping_provider','Đơn vị vận chuyển'],['shipping_code','Mã vận đơn'],['created_at','Ngày tạo']], statuses: { PENDING_SHIP:'Chờ giao', SHIPPING:'Đang giao', RECEIVED:'Đã nhận', COMPLETED:'Hoàn tất', DISPUTED:'Tranh chấp', REFUNDED:'Đã hoàn tiền' } },
  invoices: { title: 'Hóa đơn & hồ sơ thắng giá', subtitle: 'Hồ sơ được tạo khi phiên đấu giá kết thúc', columns: [['name','Tên hồ sơ'],['user_name','Người mua'],['content','Nội dung'],['status','Trạng thái'],['winning_rank','Thứ hạng'],['expiry_time','Hạn thanh toán']], statuses: { PENDING:'Chờ thanh toán', SUCCESS:'Thành công', FAILED:'Thất bại' } },
  wallets: { title: 'Ví người dùng', subtitle: 'Số dư khả dụng và số dư ký quỹ', columns: [['user_name','Chủ ví'],['user_email','Email'],['available_balance','Khả dụng'],['frozen_balance','Đóng băng'],['wallet_type','Loại ví'],['status','Trạng thái']], statuses: { ACTIVE:'Hoạt động', LOCKED:'Đã khóa' } },
  transactions: { title: 'Giao dịch', subtitle: 'Sổ giao dịch chỉ đọc, không chỉnh sửa số dư trực tiếp', columns: [['transaction_type','Loại giao dịch'],['amount','Số tiền'],['status','Trạng thái'],['reference_id','Mã tham chiếu'],['transaction_time','Thời gian']], statuses: { PENDING:'Đang xử lý', SUCCESS:'Thành công', FAILED:'Thất bại' }, sort: 'transaction_time' },
  disputes: { title: 'Khiếu nại', subtitle: 'Rà soát hồ sơ và xử lý qua quy trình nghiệp vụ', columns: [['reason','Lý do'],['user_name','Người gửi'],['order_status','Trạng thái đơn'],['status','Trạng thái khiếu nại'],['created_at','Ngày gửi']], statuses: { PENDING:'Chờ xử lý', RESOLVED:'Chấp nhận · Đã hoàn tiền', REJECTED:'Từ chối · Đã giải ngân' } },
  ekyc: { title: 'Hồ sơ eKYC', subtitle: 'Thông tin định danh được che bớt trong danh sách', columns: [['full_name','Họ và tên'],['email','Email'],['identity_card','CCCD (đã che)'],['verification_status','Trạng thái'],['phone_number','Điện thoại']], statuses: { UNVERIFIED:'Chưa xác minh', VERIFIED:'Đã xác minh', REJECTED:'Từ chối' } },
  notifications: { title: 'Thông báo', subtitle: 'Thông báo đã được tạo trong hệ thống', columns: [['title','Tiêu đề'],['content','Nội dung'],['notification_type','Loại'],['created_at','Ngày tạo']] },
  fees: { title: 'Cấu hình phí', subtitle: 'Cấu hình hiện có; thay đổi phí cần quy trình có hiệu lực rõ ràng', columns: [['name','Mã cấu hình'],['percentage','Tỷ lệ (%)'],['minimum_fee','Phí tối thiểu'],['valid_from','Hiệu lực từ'],['valid_to','Hiệu lực đến'],['description','Mô tả']] },
  roles: { title: 'Vai trò & quyền', subtitle: 'RBAC hiện tại kiểm tra role ADMIN; dữ liệu quyền được xem ở chế độ chỉ đọc', columns: [['name','Tên vai trò'],['permissions','Quyền được gán'],['id','Mã vai trò']] },
  permissions: { title: 'Danh sách quyền', subtitle: 'Các quyền được khai báo trong hệ thống (chỉ đọc)', columns: [['name','Tên quyền'],['description','Mô tả']] },
  'audit-logs': { title: 'Nhật ký quản trị', subtitle: 'Lịch sử thao tác quản trị, chỉ được đọc', columns: [['admin_username','Quản trị viên'],['action','Hành động'],['target_type','Loại đối tượng'],['target_id','Mã đối tượng'],['reason','Lý do'],['created_at','Thời gian']] },
};

const moneyFields = new Set(['current_price','start_price','bid_amount','total_amount','available_balance','frozen_balance','amount','minimum_fee']);
const dateFields = new Set(['created_at','updated_at','start_time','end_time','bid_time','transaction_time','resolved_at','expiry_time','valid_from','valid_to']);
const formatValue = (key, value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (key === 'is_active') return value ? 'Hoạt động' : 'Đã khóa';
  if (Array.isArray(value)) return value.join(', ') || '—';
  if (moneyFields.has(key)) return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Number(value));
  if (dateFields.has(key)) { const d = new Date(value); return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('vi-VN'); }
  return String(value);
};
const statusTone = value => ({ ACTIVE:'green', VERIFIED:'green', COMPLETED:'green', SUCCESS:'green', RESOLVED:'green', PENDING:'amber', PENDING_SHIP:'amber', UNVERIFIED:'slate', SCHEDULED:'blue', SHIPPING:'blue', REJECTED:'red', FAILED:'red', CANCELLED:'red', DISPUTED:'red', LOCKED:'red', REFUNDED:'blue' }[value] || 'slate');

function StatusBadge({ value, labels }) {
  if (value === true || value === false) value = value ? 'ACTIVE' : 'LOCKED';
  const text = labels?.[value] || value || '—';
  return <span className={`admin-badge admin-badge-${statusTone(value)}`}><span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />{text}</span>;
}

function RecordDialog({ record, resource, onClose }) {
  const entries = Object.entries(record || {}).filter(([key]) => !['_id','id','_rel_cache'].includes(key));
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1E1915]/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <section className="max-h-[92vh] w-full max-w-2xl overflow-hidden rounded-t-xl border border-borderline bg-white shadow-2xl sm:rounded-xl">
      <header className="flex items-center justify-between border-b border-[#EEECE6] px-5 py-4 sm:px-6"><div><div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gold-dark">HỒ SƠ {resource.toUpperCase()}</div><h2 className="mt-1 font-serif text-xl font-semibold">Chi tiết bản ghi</h2></div><button onClick={onClose} className="rounded-md p-2 text-muted hover:bg-parchment" aria-label="Đóng"><X size={18} /></button></header>
      <div className="max-h-[72vh] overflow-auto px-5 py-4 sm:px-6">{record?.identity_front_image || record?.identity_back_image ? <div className="mb-4 grid gap-3 sm:grid-cols-2">{[['Mặt trước',record.identity_front_image],['Mặt sau',record.identity_back_image]].map(([label,url]) => url && <div key={label}><div className="mb-1.5 text-xs font-medium">{label} CCCD</div><a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Ảnh ${label.toLowerCase()} CCCD`} className="max-h-64 w-full rounded-md border border-borderline object-contain" /></a></div>)}</div> : null}
        {Array.isArray(record?.images) && record.images.length > 0 && <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{record.images.map((image,index) => <a key={image.id || image._id || index} href={image.file_url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-md border border-borderline"><img src={image.file_url} alt={`Ảnh vật phẩm ${index+1}`} className="h-36 w-full object-cover" /></a>)}</div>}
        {Array.isArray(record?.evidence_urls) && record.evidence_urls.length > 0 && <div className="mb-4"><div className="mb-1.5 text-xs font-medium">Ảnh bằng chứng khiếu nại</div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{record.evidence_urls.map((url,index) => <a key={index} href={url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-md border border-borderline"><img src={url} alt={`Bằng chứng ${index+1}`} className="h-36 w-full object-cover" /></a>)}</div></div>}
        <dl className="grid gap-x-6 sm:grid-cols-2">{entries.map(([key,value]) => <div key={key} className="border-b border-[#F1EFEA] py-3"><dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">{key.replaceAll('_',' ')}</dt><dd className="mt-1 break-words text-sm text-charcoal">{typeof value === 'object' && value !== null ? <pre className="whitespace-pre-wrap text-xs">{JSON.stringify(value,null,2)}</pre> : formatValue(key,value)}</dd></div>)}</dl>
      </div><footer className="border-t border-[#EEECE6] px-5 py-3 text-right sm:px-6"><button onClick={onClose} className="rounded-md border border-borderline px-4 py-2 text-xs font-semibold hover:bg-parchment">Đóng</button></footer>
    </section>
  </div>;
}

function CategoryDialog({ initial, onClose, onSave, saving }) {
  const [name, setName] = useState(initial?.name || '');
  const [description, setDescription] = useState(initial?.description || '');
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1E1915]/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-5"><form onSubmit={e => { e.preventDefault(); onSave({ name, description }); }} className="w-full max-w-lg rounded-t-xl bg-white p-5 shadow-2xl sm:rounded-xl sm:p-6">
    <div className="mb-5 flex items-start justify-between"><div><div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gold-dark">DANH MỤC</div><h2 className="mt-1 font-serif text-xl font-semibold">{initial ? 'Chỉnh sửa danh mục' : 'Thêm danh mục'}</h2></div><button type="button" onClick={onClose} className="rounded-md p-2 text-muted hover:bg-parchment" aria-label="Đóng"><X size={18} /></button></div>
    <label className="mb-4 block text-xs font-medium">Tên danh mục<input required minLength={2} maxLength={100} className="input-luxury mt-1.5" value={name} onChange={e => setName(e.target.value)} /></label>
    <label className="mb-6 block text-xs font-medium">Mô tả<textarea maxLength={255} rows={3} className="input-luxury mt-1.5 resize-y" value={description} onChange={e => setDescription(e.target.value)} /></label>
    <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-md border border-borderline px-4 py-2.5 text-xs font-semibold">Hủy</button><button disabled={saving} className="btn-luxury-dark flex items-center gap-2 disabled:opacity-60">{saving && <LoaderCircle size={14} className="animate-spin" />}{initial ? 'Lưu thay đổi' : 'Tạo danh mục'}</button></div>
  </form></div>;
}

function NotificationDialog({ onClose, onSave, saving }) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [audience, setAudience] = useState('all');
  const [userIds, setUserIds] = useState('');
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1E1915]/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-5"><form onSubmit={e => { e.preventDefault(); onSave({ title, content, send_to_all: audience === 'all', user_ids: audience === 'selected' ? userIds.split(/[\s,;]+/).map(v => v.trim()).filter(Boolean) : [] }); }} className="w-full max-w-lg rounded-t-xl bg-white p-5 shadow-2xl sm:rounded-xl sm:p-6">
    <div className="mb-5 flex items-start justify-between"><div><div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gold-dark">THÔNG BÁO HỆ THỐNG</div><h2 className="mt-1 font-serif text-xl font-semibold">Tạo và gửi thông báo</h2></div><button type="button" onClick={onClose} className="rounded-md p-2 text-muted hover:bg-parchment" aria-label="Đóng"><X size={18} /></button></div>
    <label className="mb-4 block text-xs font-medium">Tiêu đề<input required minLength={2} maxLength={255} className="input-luxury mt-1.5" value={title} onChange={e => setTitle(e.target.value)} /></label>
    <label className="mb-4 block text-xs font-medium">Nội dung<textarea required minLength={2} maxLength={1000} rows={4} className="input-luxury mt-1.5 resize-y" value={content} onChange={e => setContent(e.target.value)} /></label>
    <label className="mb-4 block text-xs font-medium">Đối tượng nhận<select value={audience} onChange={e => setAudience(e.target.value)} className="input-luxury mt-1.5"><option value="all">Toàn bộ người dùng (tối đa 1.000)</option><option value="selected">Danh sách User ID</option></select></label>
    {audience === 'selected' && <label className="mb-5 block text-xs font-medium">User ID, ngăn cách bằng dấu phẩy<textarea required rows={3} className="input-luxury mt-1.5 resize-y font-mono text-[11px]" value={userIds} onChange={e => setUserIds(e.target.value)} placeholder="id-1, id-2" /></label>}
    <div className="mb-5 rounded-md bg-amber-50 px-3 py-2.5 text-[11px] leading-relaxed text-amber-800">Thông báo sẽ được gửi ngay và ghi vào tài khoản nhận. Không thể thu hồi sau khi gửi.</div>
    <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-md border border-borderline px-4 py-2.5 text-xs font-semibold">Hủy</button><button disabled={saving} className="btn-luxury-dark flex items-center gap-2 disabled:opacity-60">{saving && <LoaderCircle size={14} className="animate-spin" />}Gửi thông báo</button></div>
  </form></div>;
}

function DisputeDialog({ dispute, onClose, onSave, saving }) {
  const [decision, setDecision] = useState('');
  const [resolution, setResolution] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const canSave = !saving && confirmed && decision && resolution.trim().length >= 3;
  const submit = async event => {
    event.preventDefault();
    if (!canSave) return;
    setError('');
    try {
      await onSave({ decision, resolution: resolution.trim() });
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'Không xử lý được khiếu nại. Vui lòng tải lại hồ sơ.');
    }
  };
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1E1915]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-5"><form onSubmit={submit} role="dialog" aria-modal="true" aria-label="Xử lý khiếu nại" className="max-h-[94vh] overflow-y-auto break-words w-full max-w-lg rounded-t-xl bg-white p-5 shadow-2xl sm:rounded-xl sm:p-6">
    <div className="mb-5 flex items-start justify-between"><div><div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-seal">QUYẾT ĐỊNH NGHIỆP VỤ</div><h2 className="mt-1 font-serif text-xl font-semibold">Xử lý khiếu nại</h2></div><button type="button" disabled={saving} onClick={onClose} className="rounded-md p-2 text-muted hover:bg-parchment" aria-label="Đóng"><X size={18} /></button></div>
    <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900"><strong>Đơn {dispute.order_id?.slice(0, 8)} · {formatValue('total_amount', dispute.order_total_amount)}</strong>
      <p>Chấp nhận để hoàn toàn bộ tiền cho người mua. Từ chối để giải ngân cho người bán sau khi trừ phí sàn. Quyết định này không thể hoàn tác.</p></div>
    <div className="mb-2 text-xs text-muted">Lý do khiếu nại: <span className="font-medium text-charcoal">{dispute?.reason || dispute?._id}</span></div>
    {dispute?.description && <div className="mb-3 rounded bg-parchment p-2.5 text-xs text-charcoal">{dispute.description}</div>}
    {Array.isArray(dispute?.evidence_urls) && dispute.evidence_urls.length > 0 && <div className="mb-4 grid grid-cols-3 gap-2">{dispute.evidence_urls.map((url, idx) => <a key={idx} href={url} target="_blank" rel="noreferrer" className="overflow-hidden rounded border border-borderline"><img src={url} alt={`Bằng chứng ${idx + 1}`} className="h-20 w-full object-cover" /></a>)}</div>}
    <label className="mb-4 block text-xs font-medium">Kết quả<select required value={decision} onChange={e => { setDecision(e.target.value); setConfirmed(false); }} className="input-luxury mt-1.5"><option value="">Chọn kết quả…</option><option value="RESOLVED">Chấp nhận và hoàn tiền</option><option value="REJECTED">Từ chối và giải ngân</option></select></label>
    <label className="mb-4 block text-xs font-medium">{decision === 'REJECTED' ? 'Lý do từ chối' : 'Lý do quyết định'} (gửi cho cả hai bên, tối thiểu 3 ký tự)<textarea required minLength={3} maxLength={2000} rows={3} value={resolution} onChange={e => { setResolution(e.target.value); setConfirmed(false); }} placeholder="Nhập rõ lý do chấp nhận hoặc vì sao không chấp nhận khiếu nại..." className="input-luxury mt-1.5 resize-y" /></label>
    <label className="mb-5 flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-charcoal-muted"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-0.5 accent-[#4A3728]" />Tôi đã rà soát bằng chứng và xác nhận áp dụng quyết định này.</label>
    {error && <p role="alert" className="mb-3 text-sm text-seal">{error}</p>}
    <div className="flex justify-end gap-2"><button type="button" disabled={saving} onClick={onClose} className="rounded-md border border-borderline px-4 py-2.5 text-xs font-semibold">Hủy</button><button disabled={!canSave} className="flex items-center gap-2 rounded-md bg-seal px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-seal-dark disabled:opacity-50">{saving && <LoaderCircle size={14} className="animate-spin" />}Xác nhận xử lý</button></div>
  </form></div>;
}

export default function AdminResourcePage() {
  const { resource = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const config = MODULES[resource];
  const [queryInput, setQueryInput] = useState(searchParams.get('q') || '');
  const [result, setResult] = useState({ items: [], total: 0, page: 1, pages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sort, setSort] = useState(config?.sort || 'created_at');
  const [sortOrder, setSortOrder] = useState('desc');
  const [record, setRecord] = useState(null);
  const [categoryInitial, setCategoryInitial] = useState(undefined);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [disputeInitial, setDisputeInitial] = useState(null);
  const [categories, setCategories] = useState([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const page = Number(searchParams.get('page') || 1);
  const search = searchParams.get('q') || '';
  const status = searchParams.get('status') || '';
  const accountStatus = searchParams.get('account_status') || '';
  const roleFilter = searchParams.get('role') || '';
  const categoryFilter = searchParams.get('category_id') || '';
  const pageSize = 20;

  const load = useCallback(async () => {
    if (!config) return;
    setLoading(true); setError('');
    try {
      const { data } = await getAdminResource(resource, { q: search || undefined, status: status || undefined, category_id: categoryFilter || undefined, account_status: accountStatus || undefined, role: roleFilter || undefined, page, page_size: pageSize, sort_by: sort, sort_order: sortOrder });
      setResult(data);
    } catch (err) { setError(err.response?.data?.detail || 'Không tải được dữ liệu.'); }
    finally { setLoading(false); }
  }, [resource, config, search, status, categoryFilter, accountStatus, roleFilter, page, sort, sortOrder]);

  useEffect(() => { setQueryInput(search); setSort(config?.sort || 'created_at'); setSortOrder('desc'); }, [resource]);
  useEffect(() => {
    if (resource === 'products') getAdminResource('categories', { page: 1, page_size: 100 }).then(({ data }) => setCategories(data.items)).catch(() => setCategories([]));
  }, [resource]);
  useEffect(() => { load(); }, [load]);

  const notify = (message, isError = false) => { setNotice(`${isError ? 'Lỗi: ' : ''}${message}`); window.setTimeout(() => setNotice(''), 4500); };
  const patchParams = updates => { const next = new URLSearchParams(searchParams); Object.entries(updates).forEach(([key,value]) => value ? next.set(key,String(value)) : next.delete(key)); setSearchParams(next); };

  const openRecord = async row => {
    try { const { data } = await getAdminRecord(resource, row.id || row._id); setRecord(data); }
    catch (err) { notify(err.response?.data?.detail || 'Không tải được chi tiết.', true); }
  };
  const saveCategory = async payload => {
    setSaving(true);
    try { if (categoryInitial) await updateCategory(categoryInitial.id || categoryInitial._id, payload); else await createCategory(payload); setCategoryInitial(undefined); await load(); notify(categoryInitial ? 'Đã cập nhật danh mục.' : 'Đã tạo danh mục.'); }
    catch (err) { notify(err.response?.data?.detail || 'Không lưu được danh mục.', true); }
    finally { setSaving(false); }
  };
  const sendNotification = async payload => {
    setSaving(true);
    try { const { data } = await createAdminNotification(payload); setNotificationOpen(false); await load(); notify(`Đã gửi đến ${data.recipient_count} người dùng.`); }
    catch (err) { notify(err.response?.data?.detail || 'Không gửi được thông báo.', true); }
    finally { setSaving(false); }
  };
  const removeCategory = async row => {
    if (!window.confirm(`Xóa danh mục “${row.name}”? Thao tác chỉ thành công khi danh mục chưa có vật phẩm.`)) return;
    try { await deleteCategory(row.id || row._id); await load(); notify('Đã xóa danh mục.'); }
    catch (err) { notify(err.response?.data?.detail || 'Không thể xóa danh mục.', true); }
  };
  const toggleUser = async row => {
    const active = !row.is_active;
    const reason = window.prompt(active ? 'Lý do mở khóa tài khoản:' : 'Lý do khóa tài khoản:');
    if (!reason?.trim()) return;
    try { await setAccountStatus(row.id || row._id, { is_active: active, reason }); await load(); notify(active ? 'Đã mở khóa tài khoản.' : 'Đã khóa tài khoản.'); }
    catch (err) { notify(err.response?.data?.detail || 'Không cập nhật được tài khoản.', true); }
  };
  const adjudicate = async ({ decision, resolution }) => {
    if (!disputeInitial || saving) return;
    setSaving(true);
    try {
      const { data } = await resolveDispute(disputeInitial.id || disputeInitial._id, { decision, resolution });
      setDisputeInitial(null);
      await load();
      notify(data.message);
    } finally {
      setSaving(false);
    }
  };
  const exportCsv = () => {
    const columns = config.columns.map(([key,label]) => [key,label]);
    const escapeCsv = value => `"${String(value ?? '').replaceAll('"','""')}"`;
    const lines = [columns.map(([,label]) => escapeCsv(label)).join(','), ...result.items.map(row => columns.map(([key]) => escapeCsv(Array.isArray(row[key]) ? row[key].join(' / ') : row[key])).join(','))];
    const blob = new Blob(['\ufeff', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `${resource}-page-${page}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  if (!config) return <div className="admin-panel p-8 text-sm text-muted">Module quản trị không tồn tại.</div>;
  const canExport = ['orders','invoices'].includes(resource);
  const canEditCategories = resource === 'categories';
  const canToggleUsers = resource === 'users';
  const canResolveDisputes = resource === 'disputes';
  return <div className="space-y-5 animate-fade-in">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-gold-dark">QUẢN TRỊ HỆ THỐNG</div><h2 className="font-serif text-2xl font-semibold">{config.title}</h2><p className="mt-1 text-sm text-muted">{config.subtitle}</p></div><div className="flex flex-wrap items-center gap-2">{canExport && <button onClick={exportCsv} disabled={!result.items.length} className="admin-secondary-button"><Download size={15} />Xuất CSV trang này</button>}{canEditCategories && <button onClick={() => setCategoryInitial(null)} className="btn-luxury-dark flex items-center gap-2"><Plus size={15} />Thêm danh mục</button>}{resource === 'notifications' && <button onClick={() => setNotificationOpen(true)} className="btn-luxury-dark flex items-center gap-2"><Plus size={15} />Tạo thông báo</button>}</div></div>
    <section className="admin-panel flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:p-4">
      <form onSubmit={e => { e.preventDefault(); patchParams({ q: queryInput.trim(), page: 1 }); }} className="relative min-w-0 flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={queryInput} onChange={e => setQueryInput(e.target.value)} placeholder={`Tìm kiếm ${config.title.toLowerCase()}…`} className="admin-search-input" /><button type="submit" className="sr-only">Tìm kiếm</button></form>
      {config.statuses && <label className="relative flex items-center"><select value={status} onChange={e => patchParams({ status: e.target.value, page: 1 })} className="admin-filter-select"><option value="">Tất cả trạng thái</option>{Object.entries(config.statuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select><ChevronDown size={14} className="pointer-events-none absolute right-3 text-muted" /></label>}
      {resource === 'products' && <label className="relative flex items-center"><select value={categoryFilter} onChange={e => patchParams({ category_id: e.target.value, page: 1 })} className="admin-filter-select"><option value="">Mọi danh mục</option>{categories.map(category => <option key={category._id} value={category._id}>{category.name}</option>)}</select><ChevronDown size={14} className="pointer-events-none absolute right-3 text-muted" /></label>}
      {resource === 'users' && <><label className="relative flex items-center"><select value={accountStatus} onChange={e => patchParams({ account_status: e.target.value, page: 1 })} className="admin-filter-select"><option value="">Mọi tài khoản</option><option value="active">Đang hoạt động</option><option value="locked">Đã khóa</option></select><ChevronDown size={14} className="pointer-events-none absolute right-3 text-muted" /></label><label className="relative flex items-center"><select value={roleFilter} onChange={e => patchParams({ role: e.target.value, page: 1 })} className="admin-filter-select"><option value="">Mọi vai trò</option><option value="ADMIN">Quản trị viên</option><option value="USER">Người dùng</option></select><ChevronDown size={14} className="pointer-events-none absolute right-3 text-muted" /></label></>}
      <div className="flex items-center gap-2"><button onClick={load} className="admin-icon-button" title="Tải lại"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /></button><div className="hidden h-7 w-px bg-borderline sm:block" /><span className="whitespace-nowrap text-[11px] text-muted"><b className="text-charcoal">{result.total.toLocaleString('vi-VN')}</b> bản ghi</span></div>
    </section>
    {notice && <div className={`rounded-md border px-4 py-3 text-xs ${notice.startsWith('Lỗi:') ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{notice}</div>}
    <section className="admin-panel overflow-hidden">
      {error ? <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center"><div className="mb-3 text-sm font-semibold text-red-700">{error}</div><button onClick={load} className="admin-secondary-button"><RefreshCw size={14} />Thử lại</button></div> : <>
        <div className="overflow-x-auto"><table className="admin-table"><thead><tr>{config.columns.map(([key,label]) => <th key={key}><button onClick={() => { setSortOrder(v => v === 'desc' ? 'asc' : 'desc'); setSort(key); }} className="inline-flex items-center gap-1.5">{label}<ChevronsUpDown size={12} className="text-muted/70" /></button></th>)}<th className="w-24 text-right">Thao tác</th></tr></thead><tbody>
          {loading ? Array.from({length:6},(_,i)=><tr key={`skeleton-${i}`}><td colSpan={config.columns.length+1}><div className="h-4 w-full max-w-sm animate-pulse rounded bg-[#F1EFEA]" style={{ opacity: 1-i*.12 }} /></td></tr>) : result.items.map((row,index) => <tr key={row.id || row._id || index}>{config.columns.map(([key]) => <td key={key} className={key === 'name' || key === 'product_name' || key === 'full_name' ? 'font-medium text-charcoal' : ''}>{key === 'cover_image' ? row.cover_image ? <img src={row.cover_image} alt="Ảnh bìa vật phẩm" className="h-10 w-12 rounded border border-borderline object-cover" /> : <span className="text-muted">—</span> : key === 'status' || key === 'verification_status' || key === 'is_active' ? <StatusBadge value={key === 'is_active' ? row.is_active : row[key]} labels={config.statuses} /> : <span className={key === 'description' || key === 'content' || key === 'reason' ? 'line-clamp-2 max-w-[240px]' : ''}>{formatValue(key,row[key])}</span>}</td>)}<td><div className="flex justify-end gap-1">{canEditCategories && <button onClick={() => setCategoryInitial(row)} className="admin-row-action" title="Chỉnh sửa"><Pencil size={14} /></button>}{canToggleUsers && <button onClick={() => toggleUser(row)} className={`admin-row-action ${row.is_active ? 'hover:text-red-700' : 'hover:text-emerald-700'}`} title={row.is_active ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}><ShieldOff size={14} /></button>}{canResolveDisputes && row.status === 'PENDING' && <button onClick={() => setDisputeInitial(row)} className="admin-row-action hover:text-gold-dark" title="Xử lý khiếu nại"><Pencil size={14} /></button>}<button onClick={() => openRecord(row)} className="admin-row-action hover:text-mahogany" title="Xem chi tiết"><Eye size={14} /></button>{canEditCategories && <button onClick={() => removeCategory(row)} className="admin-row-action hover:text-red-700" title="Xóa danh mục"><Trash2 size={14} /></button>}</div></td></tr>)}
        </tbody></table></div>
        {!loading && !result.items.length && <div className="px-6 py-16 text-center"><div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-parchment text-gold-dark"><Search size={19} /></div><div className="font-serif text-lg font-semibold">Không tìm thấy dữ liệu</div><p className="mt-1 text-xs text-muted">Thử thay đổi từ khóa hoặc bộ lọc của bạn.</p></div>}
        {!loading && result.total > 0 && <div className="flex flex-col gap-3 border-t border-[#EEECE6] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div className="text-[11px] text-muted">Hiển thị <b className="text-charcoal">{(page-1)*pageSize+1}–{Math.min(page*pageSize,result.total)}</b> trong <b className="text-charcoal">{result.total.toLocaleString('vi-VN')}</b></div><div className="flex items-center justify-between gap-2 sm:justify-end"><span className="mr-2 text-[11px] text-muted">Trang {page} / {Math.max(result.pages,1)}</span><button disabled={page <= 1} onClick={() => patchParams({ page: page-1 })} className="admin-icon-button disabled:opacity-40" aria-label="Trang trước"><ChevronLeft size={15} /></button><button disabled={page >= result.pages} onClick={() => patchParams({ page: page+1 })} className="admin-icon-button disabled:opacity-40" aria-label="Trang sau"><ChevronRight size={15} /></button></div></div>}
      </>}</section>
    {record && <RecordDialog resource={resource} record={record} onClose={() => setRecord(null)} />}
    {categoryInitial !== undefined && <CategoryDialog initial={categoryInitial} onClose={() => setCategoryInitial(undefined)} onSave={saveCategory} saving={saving} />}
    {notificationOpen && <NotificationDialog onClose={() => setNotificationOpen(false)} onSave={sendNotification} saving={saving} />}
    {disputeInitial && <DisputeDialog dispute={disputeInitial} onClose={() => setDisputeInitial(null)} onSave={adjudicate} saving={saving} />}
  </div>;
}
