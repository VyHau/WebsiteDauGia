import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Search, User, Heart, ShoppingBag, Bell, Wallet, ChevronDown, LogOut, ShieldCheck, ClipboardList, Box, LayoutDashboard } from 'lucide-react';
import client from '../api/client';

const Layout = () => {
    const { pathname } = useLocation();
    const [profile, setProfile] = useState(null);
    const [notifications, setNotifications] = useState([]);
    const [auctionDraft, setAuctionDraft] = useState(null);

    // Keep the selected files in memory only for the trip to eKYC.
    useEffect(() => {
        if (pathname !== '/ekyc') setAuctionDraft(null);
    }, [pathname]);

    const token = localStorage.getItem('token');
    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        client.get('/auth/me', { signal: controller.signal })
            .then(({ data }) => setProfile(data))
            .catch(() => {
                if (!controller.signal.aborted) setProfile(null);
            });
        return () => controller.abort();
    }, [token, pathname]);

    useEffect(() => {
        if (!token) return;
        let stopped = false;
        let socket;
        let retry;
        let latest = 0;
        const refresh = async () => {
            const request = ++latest;
            try {
                const { data } = await client.get('/auth/me/notifications');
                if (!stopped && request === latest) setNotifications(data);
            } catch (error) {
                if (!stopped && error.response?.status === 401) setProfile(null);
            }
        };
        const connect = () => {
            const url = new URL('/auth/me/notifications/ws', client.defaults.baseURL);
            url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
            socket = new WebSocket(url);
            socket.onopen = () => socket.send(token);
            socket.onmessage = event => {
                if (JSON.parse(event.data).type === 'notifications_changed') refresh();
            };
            socket.onclose = event => {
                if (!stopped && event.code !== 4401) retry = window.setTimeout(connect, 5000);
            };
        };
        connect();
        refresh();
        // Worker notifications may originate outside the API process.
        window.addEventListener('focus', refresh);
        const interval = window.setInterval(() => {
            if (!document.hidden) refresh();
        }, 60000);
        return () => {
            stopped = true;
            window.clearTimeout(retry);
            window.clearInterval(interval);
            window.removeEventListener('focus', refresh);
            socket?.close();
        };
    }, [token]);

    const handleLogout = () => {
        localStorage.removeItem('token');
        window.location.href = '/login';
    };

    return (
        <div className="min-h-screen flex flex-col bg-parchment">
            {/* Top luxury announcement bar */}
            <div className="bg-mahogany-deep text-parchment-light text-xs py-2 px-6 border-b border-gold/20">
                <div className="max-w-[90rem] mx-auto flex justify-between items-center text-xs">
                    <div className="flex items-center gap-4">
                        <span className="text-gold font-medium flex items-center gap-1.5">
                            <ShieldCheck className="w-4 h-4 text-gold" /> Bảo chứng bởi Hội đồng Giám định Di sản
                        </span>
                        <span className="hidden md:inline text-white/30">|</span>
                        <span className="hidden md:inline text-white/70">Thanh toán Escrow ký quỹ an toàn 100%</span>
                    </div>
                    <div className="flex items-center gap-4 text-white/80">
                        <span className="hidden sm:inline">Hotline giám tuyển: <strong className="text-gold">1900 8888</strong></span>
                    </div>
                </div>
            </div>

            {/* Header / Navbar */}
            <header className="border-b border-borderline sticky top-0 bg-[#FAF7F2]/95 backdrop-blur-md z-50 shadow-sm">
                <div className="max-w-[90rem] mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
                    {/* 1. Logo (Left) */}
                    <Link to="/" aria-label="The Curator" className="flex items-center gap-2 sm:gap-3 group shrink-0">
                        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-mahogany flex items-center justify-center text-gold font-serif font-bold text-xl border border-gold/40 shadow-sm group-hover:border-gold transition-colors">
                            C
                        </div>
                        <div className="hidden min-[360px]:block">
                            <span className="text-lg sm:text-2xl font-serif font-bold tracking-tight text-charcoal block leading-none group-hover:text-gold-dark transition-colors">
                                The Curator
                            </span>
                            <span className="text-[10px] tracking-wider text-gold-dark font-medium hidden sm:block mt-1">
                                Nhà đấu giá di sản
                            </span>
                        </div>
                    </Link>

                    {/* 2. Main Navigation (Center) */}
                    <nav className="hidden lg:flex items-center gap-4 min-[1150px]:gap-6 min-[1380px]:gap-9 justify-center flex-1 whitespace-nowrap">
                        <Link to="/" className="text-xs font-semibold text-charcoal/80 hover:text-gold-dark transition-colors py-2 border-b-2 border-transparent hover:border-gold">Trang chủ</Link>
                        <Link to="/auctions" className="text-xs font-semibold text-charcoal/80 hover:text-gold-dark transition-colors py-2 border-b-2 border-transparent hover:border-gold">Sàn đấu giá</Link>
                        <a href="/#appraisal-process" className="text-xs font-semibold text-charcoal/80 hover:text-gold-dark transition-colors py-2 border-b-2 border-transparent hover:border-gold">Phòng thẩm định</a>

                        {/* Dropdown Mua Sắm */}
                        <div className="relative group py-6">
                            <button className="flex items-center gap-1 text-xs font-semibold text-charcoal/80 hover:text-gold-dark transition-colors">
                                Mua sắm <ChevronDown className="w-3 h-3 transition-transform group-hover:rotate-180 text-muted" />
                            </button>
                            <div className="absolute top-full left-1/2 -translate-x-1/2 w-60 bg-white border border-borderline shadow-xl rounded-xl overflow-hidden opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 transform origin-top -translate-y-2 group-hover:translate-y-0">
                                <ul className="py-2">
                                    <li><Link to="/auctions" className="block px-6 py-3 text-xs text-charcoal hover:bg-parchment/60 hover:text-gold-dark transition-colors">Sản phẩm đang đấu giá</Link></li>
                                    <li><Link to="/profile" className="block px-6 py-3 text-xs text-charcoal hover:bg-parchment/60 hover:text-gold-dark transition-colors">Đơn hàng đã mua</Link></li>
                                </ul>
                            </div>
                        </div>

                        {/* Dropdown Bán Hàng */}
                        <div className="relative group py-6">
                            <button className="flex items-center gap-1 text-xs font-semibold text-charcoal/80 hover:text-gold-dark transition-colors">
                                Bán hàng <ChevronDown className="w-3 h-3 transition-transform group-hover:rotate-180 text-muted" />
                            </button>
                            <div className="absolute top-full left-1/2 -translate-x-1/2 w-64 bg-white border border-borderline shadow-xl rounded-xl overflow-hidden opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 transform origin-top -translate-y-2 group-hover:translate-y-0">
                                <ul className="py-2">
                                    <li><Link to="/auctions/create" className="block px-6 py-3 text-xs text-charcoal hover:bg-parchment/60 hover:text-gold-dark transition-colors">Tạo phiên đấu giá mới</Link></li>
                                    <li><Link to="/my-auctions" className="block px-6 py-3 text-xs text-charcoal hover:bg-parchment/60 hover:text-gold-dark transition-colors">Quản lý phiên đấu giá</Link></li>
                                    <li><Link to="/profile" className="block px-6 py-3 text-xs text-charcoal hover:bg-parchment/60 hover:text-gold-dark transition-colors">Đơn hàng cần giao</Link></li>
                                </ul>
                            </div>
                        </div>

                        <a href="/#curator-story" className="text-xs font-semibold text-charcoal/80 hover:text-gold-dark transition-colors py-2 border-b-2 border-transparent hover:border-gold">Về chúng tôi</a>
                    </nav>

                    {/* 3. Right Icons (Search & User Actions) */}
                    <div className="flex items-center justify-end gap-4 2xl:gap-6">
                        {/* Search Bar */}
                        <div className="hidden xl:flex items-center bg-white rounded-full px-4 py-2 w-48 min-[1400px]:w-60 border border-borderline focus-within:border-gold focus-within:ring-2 focus-within:ring-gold/20 transition-all shadow-sm">
                            <Search className="w-4 h-4 text-muted mr-2.5 shrink-0" />
                            <input
                                type="text"
                                placeholder="Tìm cổ vật, triều đại..."
                                className="bg-transparent border-none outline-none text-xs w-full text-charcoal placeholder-muted/70"
                            />
                        </div>

                        {profile ? (
                            <div className="flex items-center space-x-5">
                                {/* Số dư Ví */}
                                <div className="hidden sm:flex flex-col items-end bg-white/70 border border-borderline px-3 py-1.5 rounded-lg">
                                    <span className="text-[8.5px] uppercase tracking-widest text-muted font-bold">Số dư ví</span>
                                    <span className="text-xs font-bold text-mahogany flex items-center gap-1 font-mono">
                                        <Wallet className="w-3.5 h-3.5 text-gold-dark" />
                                        {profile.wallet?.available_balance ? profile.wallet.available_balance.toLocaleString('vi-VN') : 0} <span className="text-[9px] uppercase font-sans">đ</span>
                                    </span>
                                </div>

                                {/* Thông báo Chuông */}
                                <div className="relative group py-4">
                                    <button className="relative text-charcoal hover:text-mahogany transition-colors pt-1.5 p-1">
                                        <Bell className="w-5 h-5 text-charcoal/80" />
                                        {notifications.filter(n => !n.is_read).length > 0 && (
                                             <span className="absolute top-0 right-0 bg-seal text-white text-[9px] w-4 h-4 flex items-center justify-center rounded-full font-bold shadow-sm ring-2 ring-white animate-pulse">
                                                {notifications.filter(n => !n.is_read).length}
                                            </span>
                                        )}
                                    </button>

                                    <div className="absolute top-12 right-0 w-80 bg-white border border-borderline shadow-2xl rounded-xl overflow-hidden opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 transform origin-top-right -translate-y-2 group-hover:translate-y-0 z-50">
                                        <div className="p-3.5 border-b border-borderline bg-parchment/40 flex justify-between items-center">
                                            <p className="font-serif text-charcoal text-sm font-bold uppercase tracking-widest">Hộp thư hệ thống</p>
                                        </div>
                                        <ul className="max-h-72 overflow-y-auto">
                                            {notifications.length > 0 ? notifications.map(n => (
                                                <li key={n.id} className={`border-b border-borderline hover:bg-parchment/50 p-4 transition-colors relative pb-8 ${n.is_read ? 'opacity-60 bg-gray-50/50' : 'bg-white'}`}>
                                                    {!n.is_read && <span className="absolute top-4 right-4 w-2 h-2 bg-seal rounded-full"></span>}
                                                    <p className={`text-xs font-bold mb-1 pr-6 ${n.is_read ? 'text-muted' : 'text-mahogany'}`}>{n.title}</p>
                                                    <p className="text-[10px] text-muted leading-relaxed line-clamp-3">{n.message}</p>
                                                    <div className="absolute bottom-2 right-4">
                                                        <Link
                                                            to={
                                                                n.type === 'auction_won' ? `/invoices/${n.reference_id}/checkout` :
                                                                    n.type === 'auction_failed' ? `/auctions/create?relist_id=${n.reference_id}` :
                                                                        n.type === 'admin_dispute_alert' ? '/admin/disputes?status=PENDING' :
                                                                            "/profile"
                                                            }
                                                            onClick={() => {
                                                                if (!n.is_read) {
                                                                    client.post(`/auth/notifications/${n.id}/read`)
                                                                        .then(() => {
                                                                            setNotifications(previous => previous.map(notif =>
                                                                                notif.id === n.id ? { ...notif, is_read: true } : notif
                                                                            ));
                                                                        });
                                                                }
                                                            }}
                                                            className="text-[9px] uppercase tracking-widest text-gold-dark font-bold hover:underline"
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
                                    <button className="flex items-center justify-center w-9 h-9 rounded-full bg-mahogany text-gold font-bold font-serif hover:bg-mahogany-dark transition-all cursor-pointer border-2 border-gold/40 shadow-sm">
                                        {profile.full_name ? profile.full_name.charAt(0).toUpperCase() : <User className="w-4 h-4" />}
                                    </button>

                                    <div className="absolute top-12 right-0 w-64 bg-white border border-borderline shadow-2xl rounded-xl overflow-hidden opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-300 transform origin-top-right -translate-y-2 group-hover:translate-y-0 z-50">
                                        <div className="p-4 border-b border-borderline bg-parchment/30">
                                            <p className="font-serif text-charcoal text-base font-bold line-clamp-1">{profile.full_name}</p>
                                            <p className="text-xs text-muted mt-0.5">{profile.email}</p>
                                        </div>
                                        <ul className="py-2">
                                            {profile.is_admin && (
                                                <li>
                                                    <Link to="/admin" className="flex items-center px-4 py-2.5 text-xs font-bold text-mahogany bg-gold/10 hover:bg-gold/20 transition-colors">
                                                        <LayoutDashboard className="w-4 h-4 mr-3 text-gold-dark" /> Trang Quản Trị Admin
                                                    </Link>
                                                </li>
                                            )}
                                            <li>
                                                <Link to="/profile" className="flex items-center px-4 py-2.5 text-xs text-charcoal hover:bg-parchment/50 hover:text-gold-dark transition-colors">
                                                    <ShieldCheck className="w-4 h-4 mr-3 text-gold" /> Hồ sơ & eKYC
                                                </Link>
                                            </li>
                                            <li>
                                                <Link to="/profile" className="flex items-center px-4 py-2.5 text-xs text-charcoal hover:bg-parchment/50 hover:text-gold-dark transition-colors">
                                                    <ClipboardList className="w-4 h-4 mr-3 text-gold" /> Quản lý ngân lượng
                                                </Link>
                                            </li>
                                        </ul>
                                        <div className="border-t border-borderline p-2">
                                            <button onClick={handleLogout} className="flex items-center w-full px-4 py-2 text-xs text-seal font-semibold hover:bg-red-50 transition-colors rounded-sm">
                                                <LogOut className="w-4 h-4 mr-3" /> Đăng xuất
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2 sm:gap-3 whitespace-nowrap">
                                <Link to="/login" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-mahogany/30 px-2.5 sm:px-4 text-xs font-semibold text-mahogany hover:bg-parchment-dark hover:border-mahogany/60 transition-colors">
                                    <User className="hidden sm:block w-4 h-4" /> Đăng nhập
                                </Link>
                                <Link to="/register" className="inline-flex h-10 items-center rounded-lg bg-mahogany px-3 sm:px-5 text-xs font-semibold text-white shadow-sm hover:bg-mahogany-dark transition-colors">
                                    Đăng ký
                                </Link>
                            </div>
                        )}
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-grow">
                <Outlet context={{ auctionDraft, setAuctionDraft, verificationStatus: profile?.verification_status }} />
            </main>

            {/* Luxury Deep Mahogany Footer */}
            <footer className="bg-[#231B15] text-[#D8D2C9] border-t border-gold/20 pt-16 pb-12 mt-24">
                <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 md:grid-cols-4 gap-12">
                    <div className="col-span-1 md:col-span-1">
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-9 h-9 rounded-sm bg-mahogany flex items-center justify-center text-gold font-serif font-bold text-lg border border-gold/40">
                                C
                            </div>
                            <span className="text-2xl font-serif font-bold tracking-tight text-white">The Curator</span>
                        </div>
                        <p className="text-xs text-[#A89F95] leading-relaxed mb-6 font-light">
                            Nhà đấu giá cổ vật và nghệ thuật di sản uy tín hàng đầu. Nơi hội tụ các kiệt tác văn hóa Á Đông được bảo chứng giám định độc lập.
                        </p>
                        <div className="inline-block border border-gold/40 px-3 py-1 text-xs text-gold font-serif">
                            Bảo chứng Escrow Protocol
                        </div>
                    </div>
                    <div>
                        <h4 className="text-xs font-bold text-gold mb-5 font-sans">Sàn đấu giá</h4>
                        <ul className="space-y-3 text-xs text-[#A89F95]">
                            <li><Link to="/auctions" className="hover:text-white transition-colors">Bộ sưu tập gốm sứ</Link></li>
                            <li><Link to="/auctions" className="hover:text-white transition-colors">Đồ gỗ mỹ nghệ cung đình</Link></li>
                            <li><Link to="/auctions" className="hover:text-white transition-colors">Tranh thủy mặc & di bản</Link></li>
                            <li><Link to="/auctions/create" className="hover:text-white transition-colors">Ký gửi hiện vật mới</Link></li>
                        </ul>
                    </div>
                    <div>
                        <h4 className="text-xs font-bold text-gold mb-5 font-sans">Quy chuẩn & dịch vụ</h4>
                        <ul className="space-y-3 text-xs text-[#A89F95]">
                            <li><a href="/#appraisal-process" className="hover:text-white transition-colors">Quy trình giám định 3 tầng</a></li>
                            <li><Link to="/ekyc" className="hover:text-white transition-colors">Thẩm định danh tính (eKYC)</Link></li>
                            <li><Link to="/" className="hover:text-white transition-colors">Bảo hiểm & vận chuyển an ninh</Link></li>
                            <li><Link to="/" className="hover:text-white transition-colors">Chính sách hoàn cọc ký quỹ</Link></li>
                        </ul>
                    </div>
                    <div>
                        <h4 className="text-xs font-bold text-gold mb-5 font-sans">Trụ sở & liên hệ</h4>
                        <p className="text-xs text-[#A89F95] leading-loose">
                            Toà nhà Di Sản The Curator<br />
                            Số 18 Tràng Tiền, Quận Hoàn Kiếm, Hà Nội<br />
                            Email: contact@curator.vn<br />
                            Hotline: 1900 8888 (24/7)
                        </p>
                    </div>
                </div>
                <div className="max-w-7xl mx-auto px-6 mt-16 pt-8 border-t border-white/10 flex flex-col md:flex-row justify-between items-center text-xs text-[#8C827A] gap-4">
                    <div>© 2026 The Curator Auction House. Tất cả các quyền được bảo lưu.</div>
                    <div className="flex gap-6">
                        <Link to="/" className="hover:text-gold transition-colors">Điều khoản dịch vụ</Link>
                        <Link to="/" className="hover:text-gold transition-colors">Bảo mật thông tin</Link>
                        <Link to="/" className="hover:text-gold transition-colors">Quy chế hoạt động</Link>
                    </div>
                </div>
            </footer>
        </div>
    );
};

export default Layout;
