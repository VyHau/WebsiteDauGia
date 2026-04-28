import { useEffect, useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { Search, User, Heart, ShoppingBag, Bell, Wallet, ChevronDown, LogOut, ShieldCheck, ClipboardList, Box } from 'lucide-react';
import client from '../api/client';

const Layout = () => {
    const navigate = useNavigate();
    const [profile, setProfile] = useState(null);
    const [notifications, setNotifications] = useState([]);

    useEffect(() => {
        // Fetch user data if token exists
        if (localStorage.getItem('token')) {
            client.get('/auth/me')
                .then(res => setProfile(res.data))
                .catch(() => setProfile(null));
                
            client.get('/auth/me/notifications')
                .then(res => setNotifications(res.data))
                .catch(console.error);
        }
    }, [navigate]);

    const handleLogout = () => {
        localStorage.removeItem('token');
        window.location.href = '/login';
    };

    return (
        <div className="min-h-screen flex flex-col">
            {/* Header / Navbar */}
            <header className="border-b border-borderline sticky top-0 bg-[#F9F8F6]/95 backdrop-blur-md z-50 shadow-sm">
                <div className="max-w-[90rem] mx-auto px-6 h-20 flex items-center justify-between">
                    {/* 1. Logo (Left) */}
                    <Link to="/" className="text-3xl font-serif font-bold italic tracking-tighter text-charcoal w-1/4">
                        The Curator
                    </Link>
                    
                    {/* 2. Main Navigation (Center) */}
                    <nav className="hidden lg:flex items-center space-x-12 justify-center flex-1">
                        <Link to="/" className="text-[11px] font-bold tracking-widest uppercase text-muted hover:text-charcoal transition-colors">Trang Chủ</Link>
                        <a href="/#auction-floor" className="text-[11px] font-bold tracking-widest uppercase text-muted hover:text-charcoal transition-colors">Sàn Đấu Giá</a>
                        
                        {/* Dropdown Mua Sắm */}
                        <div className="relative group py-8">
                            <button className="flex items-center gap-1 text-[11px] font-bold tracking-widest uppercase text-muted hover:text-charcoal transition-colors">
                                Mua Sắm <ChevronDown className="w-3 h-3 transition-transform group-hover:rotate-180" />
                            </button>
                            <div className="absolute top-full left-1/2 -translate-x-1/2 w-56 bg-white border border-borderline shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 transform origin-top -translate-y-2 group-hover:translate-y-0">
                                <ul className="py-2">
                                    <li><a href="/#auction-floor" className="block px-6 py-3 text-xs tracking-widest uppercase text-charcoal hover:bg-parchment/50 hover:text-gold transition-colors">Sản phẩm đang đấu giá</a></li>
                                    <li><Link to="/profile" className="block px-6 py-3 text-xs tracking-widest uppercase text-charcoal hover:bg-parchment/50 hover:text-gold transition-colors">Đơn hàng đã mua</Link></li>
                                </ul>
                            </div>
                        </div>

                        {/* Dropdown Bán Hàng */}
                        <div className="relative group py-8">
                            <button className="flex items-center gap-1 text-[11px] font-bold tracking-widest uppercase text-muted hover:text-charcoal transition-colors">
                                Bán Hàng <ChevronDown className="w-3 h-3 transition-transform group-hover:rotate-180" />
                            </button>
                            <div className="absolute top-full left-1/2 -translate-x-1/2 w-64 bg-white border border-borderline shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 transform origin-top -translate-y-2 group-hover:translate-y-0">
                                <ul className="py-2">
                                    <li><Link to="/auctions/create" className="block px-6 py-3 text-xs tracking-widest uppercase text-charcoal hover:bg-parchment/50 hover:text-gold transition-colors">Tạo phiên đấu giá mới</Link></li>
                                    <li><Link to="/profile" className="block px-6 py-3 text-xs tracking-widest uppercase text-charcoal hover:bg-parchment/50 hover:text-gold transition-colors">Quản lý phiên đấu giá</Link></li>
                                    <li><Link to="/profile" className="block px-6 py-3 text-xs tracking-widest uppercase text-charcoal hover:bg-parchment/50 hover:text-gold transition-colors">Đơn hàng cần giao</Link></li>
                                </ul>
                            </div>
                        </div>

                        <Link to="/blogs" className="text-[11px] font-bold tracking-widest uppercase text-muted hover:text-charcoal transition-colors">Tin Tức</Link>
                    </nav>
                    
                    {/* 3. Right Icons (Search & User Actions) */}
                    <div className="flex items-center justify-end space-x-6 w-1/4">
                        {/* Search Bar - Bo tròn */}
                        <div className="hidden xl:flex items-center bg-white rounded-full px-5 py-2 w-56 border border-borderline focus-within:border-gold focus-within:ring-2 focus-within:ring-gold/20 transition-all shadow-sm">
                            <Search className="w-4 h-4 text-muted mr-3" />
                            <input 
                                type="text" 
                                placeholder="Tìm kiếm cổ vật..." 
                                className="bg-transparent border-none outline-none text-xs w-full text-charcoal placeholder-muted"
                            />
                        </div>

                        {profile ? (
                            <div className="flex items-center space-x-5">
                                {/* Số dư Ví */}
                                <div className="hidden lg:flex flex-col items-end mr-2">
                                    <span className="text-[9px] uppercase tracking-widest text-muted font-bold">Số dư hệ thống</span>
                                    <span className="text-sm font-bold text-mahogany flex items-center gap-1">
                                        <Wallet className="w-4 h-4" /> 
                                        {profile.wallet?.available_balance ? profile.wallet.available_balance.toLocaleString('vi-VN') : 0} <span className="text-[10px] uppercase">VNĐ</span>
                                    </span>
                                </div>

                                {/* Thông báo Chuông */}
                                <div className="relative group py-4">
                                    <button className="relative text-charcoal hover:text-mahogany transition-colors pt-2">
                                        <Bell className="w-5 h-5" />
                                        {notifications.filter(n => !n.is_read).length > 0 && (
                                            <span className="absolute top-1 -right-1.5 bg-red-600 text-white text-[9px] w-4 h-4 flex items-center justify-center rounded-full font-bold shadow-sm ring-2 ring-white animate-pulse">
                                                {notifications.filter(n => !n.is_read).length}
                                            </span>
                                        )}
                                    </button>
                                    
                                    <div className="absolute top-12 right-0 w-80 bg-white border border-borderline shadow-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 transform origin-top-right -translate-y-2 group-hover:translate-y-0 z-50">
                                        <div className="p-3 border-b border-borderline bg-parchment/20 flex justify-between items-center">
                                            <p className="font-serif text-charcoal text-sm font-bold uppercase tracking-widest">Hộp thư hệ thống</p>
                                        </div>
                                        <ul className="max-h-72 overflow-y-auto">
                                            {notifications.length > 0 ? notifications.map(n => (
                                                <li key={n.id} className={`border-b border-borderline hover:bg-parchment/50 p-4 transition-colors relative pb-8 ${n.is_read ? 'opacity-60 bg-gray-50/50' : 'bg-white'}`}>
                                                    {!n.is_read && <span className="absolute top-4 right-4 w-2 h-2 bg-mahogany rounded-full"></span>}
                                                    <p className={`text-xs font-bold mb-1 pr-6 ${n.is_read ? 'text-muted' : 'text-mahogany'}`}>{n.title}</p>
                                                    <p className="text-[10px] text-muted leading-relaxed line-clamp-3">{n.message}</p>
                                                    <div className="absolute bottom-2 right-4">
                                                        <Link 
                                                            to={
                                                                n.type === 'auction_won' ? `/invoices/${n.reference_id}/checkout` : 
                                                                n.type === 'auction_failed' ? `/auctions/create?relist_id=${n.reference_id}` :
                                                                n.type === 'order_paid_notification' ? `/profile` :
                                                                "/profile"
                                                            } 
                                                            onClick={() => {
                                                                if (!n.is_read) {
                                                                    client.post(`/auth/notifications/${n.id}/read`)
                                                                        .then(() => {
                                                                            setNotifications(notifications.map(notif => 
                                                                                notif.id === n.id ? { ...notif, is_read: true } : notif
                                                                            ));
                                                                        });
                                                                }
                                                            }}
                                                            className="text-[9px] uppercase tracking-widest text-[#2f5c8f] font-bold hover:underline"
                                                        >
                                                            Xem chi tiết →
                                                        </Link>
                                                    </div>
                                                </li>
                                            )) : (
                                                <li className="p-8 text-center text-xs text-muted">Chưa có thông báo mới</li>
                                            )}
                                        </ul>
                                    </div>
                                </div>

                                {/* Avatar Dropdown */}
                                <div className="relative group py-4">
                                    <button className="flex items-center justify-center w-8 h-8 rounded-full bg-gold text-white font-bold font-serif hover:bg-mahogany transition-colors cursor-pointer border-2 border-white shadow-sm">
                                        {profile.full_name ? profile.full_name.charAt(0).toUpperCase() : <User className="w-4 h-4" />}
                                    </button>
                                    
                                    <div className="absolute top-12 right-0 w-64 bg-white border border-borderline shadow-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 transform origin-top-right -translate-y-2 group-hover:translate-y-0">
                                        <div className="p-4 border-b border-borderline bg-parchment/20">
                                            <p className="font-serif text-charcoal text-lg line-clamp-1">{profile.full_name}</p>
                                            <p className="text-[10px] text-muted tracking-widest uppercase mt-1">{profile.email}</p>
                                        </div>
                                        <ul className="py-2">
                                            <li>
                                                <Link to="/profile" className="flex items-center px-4 py-3 text-xs tracking-widest uppercase text-charcoal hover:bg-parchment/50 hover:text-gold transition-colors">
                                                    <ShieldCheck className="w-4 h-4 mr-3" /> Hồ sơ & eKYC
                                                </Link>
                                            </li>
                                            <li>
                                                <Link to="/profile" className="flex items-center px-4 py-3 text-xs tracking-widest uppercase text-charcoal hover:bg-parchment/50 hover:text-gold transition-colors">
                                                    <ClipboardList className="w-4 h-4 mr-3" /> Lịch sử Ví
                                                </Link>
                                            </li>
                                        </ul>
                                        <div className="border-t border-borderline p-2">
                                            <button onClick={handleLogout} className="flex items-center w-full px-4 py-2 text-xs tracking-widest uppercase text-red-600 font-bold hover:bg-red-50 transition-colors rounded-sm">
                                                <LogOut className="w-4 h-4 mr-3" /> Đăng xuất
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <Link to="/login" className="flex items-center gap-2 text-charcoal hover:text-mahogany transition-colors text-xs font-bold uppercase tracking-widest">
                                <User className="w-5 h-5" /> Đăng Nhập
                            </Link>
                        )}
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-grow">
                <Outlet />
            </main>

            {/* Subtle Footer */}
            <footer className="border-t border-borderline py-12 mt-20">
                <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 md:grid-cols-4 gap-8">
                    <div className="col-span-1 md:col-span-1">
                        <h2 className="text-2xl font-serif font-bold italic tracking-tighter text-charcoal mb-4">The Curator</h2>
                        <p className="text-xs text-muted leading-loose">
                            Kết nối những nhà sưu tập sành sỏi nhất thế giới với những vật phẩm phi thường về lịch sử, nghệ thuật và di sản từ năm 1924.
                        </p>
                    </div>
                    <div>
                        <h4 className="text-xs font-semibold tracking-widest uppercase text-charcoal mb-4">Nhà Đấu giá</h4>
                        <ul className="space-y-3 text-xs text-muted">
                            <li><Link to="/auctions" className="hover:text-charcoal">Danh mục Sưu tập</Link></li>
                            <li><Link to="/" className="hover:text-charcoal">Điều khoản Dịch vụ</Link></li>
                        </ul>
                    </div>
                    <div>
                        <h4 className="text-xs font-semibold tracking-widest uppercase text-charcoal mb-4">Dịch vụ</h4>
                        <ul className="space-y-3 text-xs text-muted">
                            <li><Link to="/" className="hover:text-charcoal">Vận chuyển & Giao hàng</Link></li>
                            <li><Link to="/" className="hover:text-charcoal">Liên hệ Định giá</Link></li>
                        </ul>
                    </div>
                </div>
                <div className="max-w-7xl mx-auto px-6 mt-12 text-center text-[10px] uppercase tracking-widest text-muted">
                    © 2026 Nhà đấu giá The Digital Curator. Bảo lưu mọi quyền.
                </div>
            </footer>
        </div>
    );
};

export default Layout;
