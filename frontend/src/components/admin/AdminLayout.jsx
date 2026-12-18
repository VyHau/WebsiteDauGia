import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, ArrowLeftRight, Bell, ChevronDown, ChevronLeft, ChevronRight,
  ClipboardList, Fingerprint, Gavel, LayoutDashboard, LogOut, Menu, MessageSquareWarning,
  Package, Percent, ReceiptText, Shield, ShoppingBag, Tags, Users, Wallet, X, ShieldCheck,
} from 'lucide-react';
import client from '../../api/client';

const groups = [
  { label: 'TỔNG QUAN', links: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true }] },
  { label: 'THỊ TRƯỜNG', links: [
    { to: '/admin/moderation', label: 'Tự động xét duyệt', icon: ShieldCheck },
    { to: '/admin/users', label: 'Người dùng', icon: Users },
    { to: '/admin/categories', label: 'Danh mục', icon: Tags },
    { to: '/admin/products', label: 'Vật phẩm', icon: Package },
    { to: '/admin/auctions', label: 'Phiên đấu giá', icon: Gavel },
    { to: '/admin/bids', label: 'Lượt trả giá', icon: Activity },
  ] },
  { label: 'GIAO DỊCH', links: [
    { to: '/admin/orders', label: 'Đơn hàng', icon: ShoppingBag },
    { to: '/admin/invoices', label: 'Hóa đơn', icon: ReceiptText },
    { to: '/admin/wallets', label: 'Ví người dùng', icon: Wallet },
    { to: '/admin/transactions', label: 'Giao dịch', icon: ArrowLeftRight },
    { to: '/admin/disputes', label: 'Khiếu nại', icon: MessageSquareWarning },
  ] },
  { label: 'HỆ THỐNG', links: [
    { to: '/admin/ekyc', label: 'Hồ sơ eKYC', icon: Fingerprint },
    { to: '/admin/notifications', label: 'Thông báo', icon: Bell },
    { to: '/admin/fees', label: 'Cấu hình phí', icon: Percent },
    { to: '/admin/roles', label: 'Vai trò & quyền', icon: Shield },
    { to: '/admin/permissions', label: 'Danh sách quyền', icon: Shield },
    { to: '/admin/audit-logs', label: 'Nhật ký quản trị', icon: ClipboardList },
  ] },
];

const titleByPath = Object.fromEntries(groups.flatMap(group => group.links.map(link => [link.to, link.label])));

export default function AdminLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const currentTitle = titleByPath[location.pathname] || 'Chi tiết';
  const logout = () => {
    localStorage.removeItem('token');
    setAccountOpen(false);
    navigate('/login', { replace: true });
  };

  const sidebarCollapsed = collapsed && !mobileOpen;
  const sidebar = (
    <aside className={`admin-sidebar ${sidebarCollapsed ? 'admin-sidebar-collapsed' : ''} ${mobileOpen ? 'admin-sidebar-mobile-open' : ''}`}>
      <div className="flex h-[76px] items-center gap-3 border-b border-white/10 px-5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-gold/50 font-serif text-xl text-gold">C</div>
        {!collapsed && <div className="min-w-0"><div className="font-serif text-[17px] tracking-wide text-white">The Curator</div><div className="mt-0.5 text-[9px] font-semibold tracking-[0.2em] text-white/45">ADMINISTRATION</div></div>}
        <button onClick={() => setMobileOpen(false)} className="ml-auto text-white/60 md:hidden" aria-label="Đóng menu"><X size={19} /></button>
      </div>
      <nav className="admin-nav-scroll px-3 py-5">
        {groups.map(group => <section key={group.label} className="mb-6">
          {!sidebarCollapsed && <div className="mb-2 px-3 text-[9px] font-semibold tracking-[0.2em] text-white/35">{group.label}</div>}
          {group.links.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} title={sidebarCollapsed ? label : undefined} onClick={() => setMobileOpen(false)} className={({ isActive }) => `admin-nav-link ${isActive ? 'admin-nav-link-active' : ''}`}>
            <Icon size={17} strokeWidth={1.7} /><span className={sidebarCollapsed ? 'hidden' : ''}>{label}</span>
          </NavLink>)}
        </section>)}
      </nav>
      <button onClick={() => setCollapsed(v => !v)} className="hidden h-12 w-full items-center justify-center border-t border-white/10 text-white/55 transition hover:text-gold md:flex" aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}>
        {collapsed ? <ChevronRight size={17} /> : <><ChevronLeft size={16} /><span className="ml-2 text-xs">Thu gọn menu</span></>}
      </button>
    </aside>
  );

  return <div className="admin-app min-h-screen bg-[#F7F6F2] text-charcoal">
    <div className={`admin-sidebar-desktop ${collapsed ? 'admin-sidebar-wrapper-collapsed' : ''} ${mobileOpen ? 'admin-sidebar-mobile-visible' : ''}`}>{sidebar}</div>
    {mobileOpen && <button className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMobileOpen(false)} aria-label="Đóng điều hướng" />}
    <div className={`admin-main ${collapsed ? 'admin-main-expanded' : ''}`}>
      <header className="admin-header sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-[#EAE7DF] bg-white/95 px-4 backdrop-blur sm:px-7 lg:px-9">
        <div className="flex min-w-0 items-center gap-3">
          <button onClick={() => setMobileOpen(true)} className="rounded-md p-2 text-charcoal-muted hover:bg-parchment md:hidden" aria-label="Mở menu"><Menu size={20} /></button>
          <div className="min-w-0"><div className="text-[10px] font-medium uppercase tracking-[0.16em] text-muted">The Curator <span className="px-1.5 text-gold">/</span> Quản trị</div><h1 className="mt-1 truncate font-serif text-[19px] font-semibold sm:text-[21px]">{currentTitle}</h1></div>
        </div>
        <div className="relative flex items-center gap-2 sm:gap-4">
          <button onClick={() => navigate('/admin/disputes')} className="relative rounded-md p-2 text-muted transition hover:bg-parchment hover:text-mahogany" aria-label="Xem khiếu nại"><Bell size={18} /><span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-gold" /></button>
          <span className="hidden h-8 w-px bg-borderline sm:block" />
          <button onClick={() => setAccountOpen(v => !v)} className="flex items-center gap-2 rounded-md p-1.5 transition hover:bg-parchment">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-mahogany text-sm font-medium text-gold-light">A</span>
            <span className="hidden text-left sm:block"><span className="block text-xs font-semibold">Quản trị viên</span><span className="block text-[10px] text-muted">ADMIN</span></span>
            <ChevronDown size={14} className="hidden text-muted sm:block" />
          </button>
          {accountOpen && <div className="absolute right-0 top-12 w-44 rounded-lg border border-borderline bg-white p-1.5 shadow-xl"><button onClick={logout} className="flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm text-charcoal-muted hover:bg-red-50 hover:text-red-700"><LogOut size={15} /> Đăng xuất</button></div>}
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1580px] px-4 py-6 sm:px-7 sm:py-8 lg:px-9 lg:py-9"><Outlet /></main>
      <footer className="px-5 pb-6 text-center text-[10px] tracking-wide text-muted/70">THE CURATOR <span className="px-1 text-gold">·</span> ADMIN CONSOLE</footer>
    </div>
  </div>;
}
