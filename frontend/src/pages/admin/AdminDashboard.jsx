import { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, ArrowUpRight, Gavel, Package, ShieldCheck, ShoppingBag, Users, Wallet } from 'lucide-react';
import { getAdminOverview } from '../../api/admin';

const money = value => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Number(value || 0));
const number = value => new Intl.NumberFormat('vi-VN').format(Number(value || 0));

function LineChart({ title, subtitle, data, color = '#A88343', currency = false }) {
  const chart = useMemo(() => {
    if (!data?.length) return null;
    const values = data.map(item => Number(item.total || 0));
    const max = Math.max(...values, 1);
    const min = Math.min(...values, 0);
    const span = max - min || 1;
    const points = values.map((value, index) => `${data.length < 2 ? 50 : (index / (data.length - 1)) * 100},${88 - ((value - min) / span) * 76}`).join(' ');
    return { points, max };
  }, [data]);
  return <section className="admin-panel min-w-0 p-5 sm:p-6">
    <div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="font-serif text-[17px] font-semibold">{title}</h2><p className="mt-1 text-xs text-muted">{subtitle}</p></div><span className="rounded-md bg-parchment px-2.5 py-1 text-[10px] font-medium text-muted">Theo ngày</span></div>
    {chart ? <><div className="mb-2 flex justify-between text-[10px] text-muted"><span>{currency ? money(chart.max) : number(chart.max)}</span><span>0</span></div><div className="relative h-[180px] w-full"><div className="absolute inset-0 flex flex-col justify-between"><span className="border-t border-dashed border-[#EAE7DF]" /><span className="border-t border-dashed border-[#EAE7DF]" /><span className="border-t border-dashed border-[#EAE7DF]" /><span className="border-t border-[#EAE7DF]" /></div><svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible"><defs><linearGradient id={`fill-${title.replaceAll(' ', '-')}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".18" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs><polygon points={`0,100 ${chart.points} 100,100`} fill={`url(#fill-${title.replaceAll(' ', '-')})`} /><polyline points={chart.points} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" /></svg></div><div className="mt-2 flex justify-between text-[9px] text-muted"><span>{data[0]?._id || '—'}</span><span>{data[Math.floor((data.length - 1) / 2)]?._id || ''}</span><span>{data[data.length - 1]?._id || '—'}</span></div></> : <div className="flex h-[215px] items-center justify-center text-sm text-muted">Chưa có dữ liệu trong khoảng thời gian này</div>}
  </section>;
}

function StatCard({ label, value, caption, icon: Icon, tone = 'gold' }) {
  const tones = { gold: 'bg-[#F5EFE3] text-[#8A6A33]', blue: 'bg-blue-50 text-blue-700', green: 'bg-emerald-50 text-emerald-700', red: 'bg-rose-50 text-rose-700' };
  return <div className="admin-panel p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-luxury-lg sm:p-5">
    <div className="flex items-start justify-between gap-2"><div className="text-xs font-medium text-muted">{label}</div><span className={`flex h-9 w-9 items-center justify-center rounded-lg ${tones[tone]}`}><Icon size={17} strokeWidth={1.8} /></span></div>
    <div className="mt-4 font-serif text-[25px] font-semibold leading-none tracking-tight">{value}</div><div className="mt-2 text-[10px] text-muted">{caption}</div>
  </div>;
}

export default function AdminDashboard() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setState('loading'); setError('');
    getAdminOverview(days).then(({ data: result }) => { if (alive) { setData(result); setState('ready'); } }).catch(err => { if (alive) { setError(err.response?.data?.detail || 'Không tải được số liệu tổng quan.'); setState('error'); } });
    return () => { alive = false; };
  }, [days]);

  if (state === 'loading') return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="admin-panel h-32 animate-pulse bg-white" />)}</div>;
  if (state === 'error') return <div className="admin-panel flex items-center gap-3 p-6 text-sm text-red-700"><AlertTriangle size={18} />{error}<button onClick={() => setDays(days)} className="ml-auto font-semibold underline">Thử lại</button></div>;
  const s = data.stats;
  const statusLabels = { PENDING: 'Chờ bắt đầu', SCHEDULED: 'Đã lên lịch', ACTIVE: 'Đang diễn ra', ENDED: 'Đã kết thúc', FAILED: 'Không thành công', CANCELLED: 'Đã hủy', REJECTED: 'Từ chối' };
  const maxStatus = Math.max(1, ...data.auction_status.map(item => item.count));
  const maxCategory = Math.max(1, ...data.category_series.map(item => item.count));
  return <div className="space-y-6 animate-fade-in">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-gold-dark">TỔNG QUAN VẬN HÀNH</div><h2 className="font-serif text-2xl font-semibold sm:text-[28px]">Chào buổi sáng</h2><p className="mt-1 text-sm text-muted">Tình hình sàn đấu giá được tổng hợp từ dữ liệu hệ thống.</p></div><label className="flex items-center gap-2 self-start text-xs text-muted sm:self-auto"><span>Khoảng thời gian</span><select value={days} onChange={e => setDays(Number(e.target.value))} className="rounded-md border border-borderline bg-white px-3 py-2 text-xs text-charcoal outline-none focus:border-gold"><option value={7}>7 ngày</option><option value={30}>30 ngày</option><option value={90}>90 ngày</option><option value={365}>12 tháng</option></select></label></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Người dùng" value={number(s.users)} caption={`${number(s.verified_users)} hồ sơ đã xác minh`} icon={Users} tone="blue" />
      <StatCard label="Vật phẩm" value={number(s.products)} caption="Tổng số vật phẩm trong kho" icon={Package} />
      <StatCard label="Phiên đang diễn ra" value={number(s.active_auctions)} caption={`${number(s.upcoming_auctions)} phiên sắp bắt đầu`} icon={Gavel} tone="green" />
      <StatCard label="Tổng phiên đấu giá" value={number(s.auctions)} caption={`${number(s.ended_auctions)} phiên đã kết thúc`} icon={Activity} />
      <StatCard label="Giá trị giao dịch thành công" value={money(s.completed_gmv)} caption={`GMV đơn COMPLETED trong ${days} ngày`} icon={ShoppingBag} tone="blue" />
      <StatCard label="Doanh thu phí nền tảng" value={money(s.platform_revenue)} caption={`Giao dịch FEE thành công trong ${days} ngày`} icon={Wallet} />
      <StatCard label="Đơn hàng" value={number(s.orders)} caption="Tất cả trạng thái đơn hàng" icon={ShoppingBag} />
      <StatCard label="Khiếu nại chờ xử lý" value={number(s.pending_disputes)} caption="Cần quản trị viên rà soát" icon={AlertTriangle} tone="red" />
    </div>
    <div className="grid gap-4 xl:grid-cols-2"><LineChart title="Doanh thu phí nền tảng" subtitle="Tổng giao dịch loại FEE theo ngày" data={data.revenue_series} currency /><LineChart title="Đăng ký người dùng" subtitle="Số hồ sơ tạo mới theo ngày" data={data.registration_series} color="#526F74" /></div>
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="admin-panel p-5 sm:p-6"><div className="mb-5"><h2 className="font-serif text-[17px] font-semibold">Trạng thái phiên đấu giá</h2><p className="mt-1 text-xs text-muted">Phân bổ trên toàn bộ phiên hiện có</p></div><div className="space-y-4">{data.auction_status.filter(x => x.count || ['PENDING', 'ACTIVE', 'ENDED'].includes(x.status)).map(item => <div key={item.status}><div className="mb-1.5 flex justify-between text-xs"><span className="text-charcoal-muted">{statusLabels[item.status]}</span><span className="font-semibold">{number(item.count)}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-[#F0EEE8]"><div className={`h-full rounded-full ${item.status === 'ACTIVE' ? 'bg-emerald-600' : item.status === 'PENDING' || item.status === 'SCHEDULED' ? 'bg-gold' : 'bg-[#A8A39A]'}`} style={{ width: `${item.count ? Math.max(3, item.count / maxStatus * 100) : 0}%` }} /></div></div>)}</div></section>
      <section className="admin-panel p-5 sm:p-6"><div className="mb-5"><h2 className="font-serif text-[17px] font-semibold">Vật phẩm theo danh mục</h2><p className="mt-1 text-xs text-muted">Tối đa 8 danh mục có nhiều vật phẩm nhất</p></div>{data.category_series.length ? <div className="space-y-4">{data.category_series.map(item => <div key={item.category}><div className="mb-1.5 flex justify-between gap-3 text-xs"><span className="truncate text-charcoal-muted">{item.category}</span><span className="font-semibold">{number(item.count)}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-[#F0EEE8]"><div className="h-full rounded-full bg-mahogany/75" style={{ width: `${Math.max(3, item.count / maxCategory * 100)}%` }} /></div></div>)}</div> : <div className="py-10 text-center text-sm text-muted">Chưa có dữ liệu danh mục</div>}</section>
    </div>
    <section className="admin-panel overflow-hidden"><div className="flex items-center justify-between border-b border-[#EEECE6] px-5 py-4 sm:px-6"><div><h2 className="font-serif text-[17px] font-semibold">Hoạt động đấu giá gần đây</h2><p className="mt-1 text-xs text-muted">Các lượt trả giá mới nhất</p></div><span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-600" /> Dữ liệu trực tiếp</span></div>{data.recent_activity.length ? <div className="divide-y divide-[#F0EEE8]">{data.recent_activity.map(item => <div key={item.id} className="flex items-center gap-3 px-5 py-3.5 sm:px-6"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F5EFE3] text-gold-dark"><Gavel size={15} /></span><div className="min-w-0 flex-1"><div className="truncate text-xs font-medium">{item.label}</div><div className="mt-1 text-[10px] text-muted">{item.created_at ? new Date(item.created_at).toLocaleString('vi-VN') : '—'}</div></div><div className="whitespace-nowrap text-xs font-semibold">{money(item.amount)}</div><ArrowUpRight size={14} className="hidden text-muted sm:block" /></div>)}</div> : <div className="px-6 py-12 text-center text-sm text-muted"><ShieldCheck size={22} className="mx-auto mb-2 text-gold" />Chưa có lượt trả giá nào.</div>}</section>
  </div>;
}
