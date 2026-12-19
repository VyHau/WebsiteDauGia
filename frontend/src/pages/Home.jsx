import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import client from '../api/client';
import AuctionCard from '../components/AuctionCard';
import { ShieldCheck, Award, Sparkles, CheckCircle2, ArrowRight, Clock, FileCheck, Search, Filter } from 'lucide-react';

export default function Home() {
    const [auctions, setAuctions] = useState([]);
    const [categories, setCategories] = useState([]);
    const [searchParams, setSearchParams] = useSearchParams();
    
    // Lấy query từ URL
    const currentStatus = searchParams.get('status') || '';
    const currentCategory = searchParams.get('category_id') || '';

    useEffect(() => {
        // Load danh mục
        client.get('/auctions/categories').then(res => setCategories(res.data)).catch(console.error);
    }, []);

    useEffect(() => {
        // Build Url
        const params = new URLSearchParams();
        if (currentStatus) params.append('status', currentStatus);
        if (currentCategory) params.append('category_id', currentCategory);
        
        const qs = params.toString();
        client.get(`/auctions${qs ? '?' + qs : ''}`).then(res => setAuctions(res.data)).catch(err => console.error(err));
    }, [currentStatus, currentCategory]);

    const updateFilter = (key, value) => {
        const newParams = new URLSearchParams(searchParams);
        if (value) {
            newParams.set(key, value);
        } else {
            newParams.delete(key);
        }
        setSearchParams(newParams);
    };

    return (
        <div className="animate-fade-in">
            {/* 1. HERO BANNER: VẺ ĐẸP VĨNH CỬU - DI SẢN Á ĐÔNG */}
            <section className="bg-gradient-to-br from-[#4A3728] via-[#3E2E21] to-[#2B1F17] text-parchment py-20 lg:py-28 px-6 relative overflow-hidden border-b border-gold/30">
                {/* Background ambient lighting */}
                <div className="absolute top-0 right-1/4 w-96 h-96 bg-gold/15 rounded-full blur-[100px] pointer-events-none"></div>
                <div className="absolute bottom-0 left-10 w-80 h-80 bg-black/40 rounded-full blur-[80px] pointer-events-none"></div>

                <div className="max-w-7xl mx-auto flex flex-col lg:flex-row items-center gap-12 lg:gap-16 relative z-10">
                    <div className="w-full lg:w-3/5 text-left">
                        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-white/10 backdrop-blur-sm border border-gold/40 rounded-full text-xs text-gold font-medium mb-6">
                            <Sparkles className="w-3.5 h-3.5 text-gold" />
                            Hội đồng đấu giá di sản hoàng gia
                        </div>

                        <h1 className="text-4xl sm:text-6xl lg:text-7xl font-serif text-white leading-[1.1] mb-6 tracking-tight">
                            Vẻ đẹp vĩnh cửu<br />
                            <span className="italic font-normal text-gold-light tracking-normal">di sản Á Đông</span>
                        </h1>

                        <p className="text-sm sm:text-base leading-relaxed text-[#D6CECA] mb-8 font-light max-w-2xl text-justify">
                            Nơi giao thoa của lịch sử và nghệ thuật đỉnh cao. Chúng tôi kết nối những nhà sưu tầm tinh hoa toàn cầu với các hiện vật gốm sứ hoa lam, bảo vật cung đình và tác phẩm quý hiếm được giám định độc lập và bảo hộ bởi hợp đồng ký quỹ Escrow.
                        </p>

                        <div className="flex flex-wrap items-center gap-4 mb-10">
                            <a 
                                href="#auction-floor" 
                                className="bg-gradient-to-r from-gold via-gold-bright to-gold text-mahogany-deep px-7 py-3 rounded-lg text-xs font-bold hover:brightness-105 transition-all shadow-lg shadow-gold/25 flex items-center gap-2"
                            >
                                <span>Khám phá sàn đấu giá</span>
                                <ArrowRight className="w-4 h-4" />
                            </a>
                            <a 
                                href="#appraisal-process" 
                                className="border border-white/40 text-parchment hover:border-gold hover:text-gold px-7 py-3 rounded-lg text-xs font-semibold transition-all backdrop-blur-sm"
                            >
                                Quy trình giám định
                            </a>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-6 border-t border-white/15 text-[11px] text-[#CFC7C0]">
                            <div className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-gold shrink-0" />
                                <span>Giám định 3 tầng chuyên gia</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <ShieldCheck className="w-4 h-4 text-gold shrink-0" />
                                <span>Thanh toán Escrow 100% an toàn</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <Award className="w-4 h-4 text-gold shrink-0" />
                                <span>Chứng thư bảo chứng độc bản</span>
                            </div>
                        </div>
                    </div>
                    
                    {/* Hero Antique Artwork Staging */}
                    <div className="w-full lg:w-2/5 flex justify-center relative">
                        {/* Rounded Luxury Museum Frame with Deep Shadow & Ambient Glow */}
                        <div className="relative w-64 sm:w-72 lg:w-[340px] aspect-[9/16] rounded-2xl border-2 border-gold/50 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.85),0_0_35px_rgba(197,160,89,0.3)] ring-1 ring-gold/30 group overflow-hidden bg-[#2A1F18] transition-transform duration-500 hover:scale-[1.01]">
                            {/* Inner border frame */}
                            <div className="absolute inset-3 border border-gold/30 rounded-xl pointer-events-none z-10"></div>

                            {/* Top badge */}
                            <div className="absolute top-5 left-5 z-20 bg-black/70 backdrop-blur-md text-gold-light text-[11px] px-3.5 py-1.5 rounded-full border border-gold/40 font-serif shadow-md">
                                Cổ vật hoàng cung
                            </div>
                            
                            {/* Full frame image */}
                            <img 
                                src="/images/hero-antique-clock.png" 
                                alt="Đồng hồ cúc cu gỗ chạm khắc cổ" 
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                            />
                            
                            {/* Bottom live indicator */}
                            <div className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-white/95 backdrop-blur-sm text-charcoal px-4 py-2 border border-gold/50 shadow-2xl flex items-center gap-2.5 rounded-full z-20 whitespace-nowrap">
                                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></div>
                                <span className="text-[11px] font-bold text-mahogany font-serif">
                                    Đang đấu giá trực tiếp
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* 2. KHỐI 3 ĐIỂM NHẤN GIÁM TUYỂN (CURATOR HIGHLIGHTS) */}
            <section className="max-w-7xl mx-auto px-6 py-16 -mt-8 relative z-20">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="bg-white border border-borderline p-6 rounded-2xl shadow-luxury hover:shadow-luxury-lg hover:-translate-y-0.5 hover:border-gold/60 transition-all group flex gap-4 items-center">
                        <div className="w-20 h-20 bg-[#EFEAE2] rounded-xl overflow-hidden shrink-0 shadow-sm">
                            <img src="https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?q=80&w=300" className="w-full h-full object-cover mix-blend-multiply group-hover:scale-110 transition-transform duration-500" alt="Gốm sứ" />
                        </div>
                        <div>
                            <span className="text-xs text-gold-dark font-bold block mb-1">Bộ sưu tập tiêu biểu</span>
                            <h3 className="font-serif text-charcoal text-base font-bold group-hover:text-gold-dark transition-colors">Gốm sứ hoa lam triều Lê</h3>
                            <a href="#auction-floor" onClick={() => updateFilter('status', 'ACTIVE')} className="text-xs text-muted group-hover:text-mahogany font-medium mt-2 inline-flex items-center gap-1">
                                Xem các phiên đấu →
                            </a>
                        </div>
                    </div>

                    <div className="bg-white border border-borderline p-6 rounded-2xl shadow-luxury hover:shadow-luxury-lg hover:-translate-y-0.5 hover:border-gold/60 transition-all group flex gap-4 items-center">
                        <div className="w-20 h-20 bg-[#EFEAE2] rounded-xl overflow-hidden shrink-0 shadow-sm">
                            <img src="https://images.unsplash.com/photo-1596484552834-6a58f850e0a1?q=80&w=300" className="w-full h-full object-cover mix-blend-multiply group-hover:scale-110 transition-transform duration-500" alt="Đồ gỗ" />
                        </div>
                        <div>
                            <span className="text-xs text-gold-dark font-bold block mb-1">Mỹ nghệ cung đình</span>
                            <h3 className="font-serif text-charcoal text-base font-bold group-hover:text-gold-dark transition-colors">Đồ gỗ cẩn ốc xà cừ</h3>
                            <a href="#auction-floor" onClick={() => updateFilter('status', 'ACTIVE')} className="text-xs text-muted group-hover:text-mahogany font-medium mt-2 inline-flex items-center gap-1">
                                Khám phá hiện vật →
                            </a>
                        </div>
                    </div>

                    <div className="bg-white border border-borderline p-6 rounded-2xl shadow-luxury hover:shadow-luxury-lg hover:-translate-y-0.5 hover:border-gold/60 transition-all group flex gap-4 items-center">
                        <div className="w-20 h-20 bg-[#EFEAE2] rounded-xl overflow-hidden shrink-0 shadow-sm">
                            <img src="https://images.unsplash.com/photo-1582561424760-0321d75e81fa?q=80&w=300" className="w-full h-full object-cover mix-blend-multiply group-hover:scale-110 transition-transform duration-500" alt="Tranh thủy mặc" />
                        </div>
                        <div>
                            <span className="text-xs text-gold-dark font-bold block mb-1">Hội họa & cổ thư</span>
                            <h3 className="font-serif text-charcoal text-base font-bold group-hover:text-gold-dark transition-colors">Tranh thủy mặc & di bản</h3>
                            <a href="#auction-floor" onClick={() => updateFilter('status', 'ACTIVE')} className="text-xs text-muted group-hover:text-mahogany font-medium mt-2 inline-flex items-center gap-1">
                                Đăng ký đấu giá →
                            </a>
                        </div>
                    </div>
                </div>
            </section>

            {/* 3. SÀN ĐẤU GIÁ TRỰC TIẾP (AUCTION FLOOR) */}
            <section className="max-w-7xl mx-auto px-6 py-12" id="auction-floor">
                <div className="flex flex-col md:flex-row md:items-end justify-between border-b border-borderline pb-6 mb-10 gap-4">
                    <div>
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold-dark mb-2">
                            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                            Sàn đấu giá trực tiếp
                        </div>
                        <h2 className="text-3xl sm:text-4xl font-serif text-charcoal tracking-tight">
                            Hiện vật đang niêm yết
                        </h2>
                    </div>
                    <p className="text-muted text-xs max-w-md font-light">
                        Mỗi phiên đấu giá đều được giám sát thời gian thực với tính năng bảo vệ chống giật giá ở phút chót (Anti-sniping protocol).
                    </p>
                </div>

                {/* Filter Bar */}
                <div className="bg-white border border-borderline p-4 rounded-2xl shadow-luxury mb-10 flex flex-wrap items-center justify-between gap-4">
                    {/* Status Tabs */}
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-muted mr-2 flex items-center gap-1">
                            <Filter className="w-3.5 h-3.5" /> Trạng thái:
                        </span>
                        <button 
                            onClick={() => updateFilter('status', '')}
                            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all ${currentStatus === '' ? 'bg-mahogany text-white shadow-sm' : 'bg-parchment text-charcoal hover:bg-parchment-dark'}`}
                        >
                            Tất cả
                        </button>
                        <button 
                            onClick={() => updateFilter('status', 'ACTIVE')}
                            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 ${currentStatus === 'ACTIVE' ? 'bg-emerald-700 text-white shadow-sm' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'}`}
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                            Đang diễn ra
                        </button>
                        <button 
                            onClick={() => updateFilter('status', 'PENDING')}
                            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all flex items-center gap-1.5 ${currentStatus === 'PENDING' ? 'bg-amber-700 text-white shadow-sm' : 'bg-amber-50 text-amber-800 hover:bg-amber-100'}`}
                        >
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            Sắp bắt đầu
                        </button>
                        <button 
                            onClick={() => updateFilter('status', 'CLOSED')}
                            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all ${currentStatus === 'CLOSED' ? 'bg-stone-700 text-white shadow-sm' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'}`}
                        >
                            Đã kết thúc
                        </button>
                    </div>

                    {/* Category Selector */}
                    {categories.length > 0 && (
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-muted">Danh mục:</span>
                            <select 
                                value={currentCategory} 
                                onChange={(e) => updateFilter('category_id', e.target.value)}
                                className="bg-parchment border border-borderline text-xs font-medium text-charcoal px-3 py-1.5 rounded-lg outline-none focus:border-gold"
                            >
                                <option value="">Tất cả phân loại cổ vật</option>
                                {categories.map(c => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                        </div>
                    )}
                </div>

                {/* Grid hiện vật */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {auctions.map(auc => (
                        <AuctionCard key={auc.id} auc={auc} />
                    ))}
                </div>

                {auctions.length === 0 && (
                    <div className="text-center py-20 px-6 bg-white border border-dashed border-borderline rounded-2xl shadow-sm">
                        <div className="w-12 h-12 rounded-full bg-parchment flex items-center justify-center mx-auto mb-3 text-muted">
                            <Search className="w-5 h-5" />
                        </div>
                        <h3 className="font-serif text-xl text-charcoal mb-2">Chưa có hiện vật nào phù hợp</h3>
                        <p className="text-xs text-muted max-w-sm mx-auto mb-4">Bạn vui lòng chuyển trạng thái bộ lọc hoặc quay trở lại trong phiên đấu giá tiếp theo.</p>
                        <button onClick={() => { updateFilter('status', ''); updateFilter('category_id', ''); }} className="btn-luxury-dark text-xs">
                            Xem tất cả phiên đấu giá
                        </button>
                    </div>
                )}
            </section>

            {/* 4. PHÒNG THẨM ĐỊNH & QUY TRÌNH GIÁM ĐỊNH KHOA HỌC */}
            <section className="bg-white border-y border-borderline py-20 px-6 my-16" id="appraisal-process">
                <div className="max-w-7xl mx-auto">
                    <div className="text-center max-w-2xl mx-auto mb-16">
                        <span className="text-xs text-gold-dark font-bold block mb-2">Bảo chứng di sản</span>
                        <h2 className="text-3xl sm:text-4xl font-serif text-charcoal mb-4">Quy trình giám định khoa học</h2>
                        <p className="text-xs text-muted leading-relaxed">
                            Mỗi cổ vật xuất hiện tại The Curator đều trải qua quy trình xác minh 3 tầng độc lập, đảm bảo loại trừ triệt để hàng phục dựng và bảo lưu giá trị lịch sử đích thực.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-16">
                        <div className="bg-parchment p-8 rounded-2xl border border-borderline shadow-luxury flex flex-col justify-between">
                            <div>
                                <span className="font-serif text-4xl text-gold/60 font-bold block mb-4">01</span>
                                <h3 className="font-serif text-xl text-charcoal font-bold mb-3">Hiển vi quang học & men</h3>
                                <p className="text-xs text-muted leading-relaxed">
                                    Soi cắt lớp men bề mặt ở độ phóng đại cao nhằm nhận diện độ phong hóa tự nhiên, rạn chân chim và dấu vết ma sát thời gian nguyên bản.
                                </p>
                            </div>
                            <div className="mt-6 pt-4 border-t border-borderline/80 text-xs text-mahogany font-semibold">
                                Phân tích vật lý
                            </div>
                        </div>

                        <div className="bg-parchment p-8 rounded-2xl border border-borderline shadow-luxury flex flex-col justify-between">
                            <div>
                                <span className="font-serif text-4xl text-gold/60 font-bold block mb-4">02</span>
                                <h3 className="font-serif text-xl text-charcoal font-bold mb-3">Quang phổ huỳnh quang (XRF)</h3>
                                <p className="text-xs text-muted leading-relaxed">
                                    Phân tích định tính nguyên tố hóa học của đất nung, hợp kim đồng và thuốc màu nhằm xác định đúng công thức lò nung lịch sử cổ xưa.
                                </p>
                            </div>
                            <div className="mt-6 pt-4 border-t border-borderline/80 text-xs text-mahogany font-semibold">
                                Giám định hóa nghiệm
                            </div>
                        </div>

                        <div className="bg-parchment p-8 rounded-2xl border border-borderline shadow-luxury flex flex-col justify-between">
                            <div>
                                <span className="font-serif text-4xl text-gold/60 font-bold block mb-4">03</span>
                                <h3 className="font-serif text-xl text-charcoal font-bold mb-3">Đối chiếu sử liệu cung đình</h3>
                                <p className="text-xs text-muted leading-relaxed">
                                    Hội đồng giáo sư và chuyên gia bảo tàng đối chiếu họa tiết rồng phượng, triện chỉ và tư liệu lịch sử để cấp chứng thư bảo chứng.
                                </p>
                            </div>
                            <div className="mt-6 pt-4 border-t border-borderline/80 text-xs text-mahogany font-semibold">
                                Hội đồng thẩm duyệt
                            </div>
                        </div>
                    </div>

                    {/* Certificate Card Showcase */}
                    <div className="bg-[#FAF7F2] border-2 border-gold/40 p-8 sm:p-12 rounded-2xl max-w-4xl mx-auto shadow-luxury-lg relative overflow-hidden">
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-8">
                            <div className="flex-1 text-left">
                                <span className="seal-stamp mb-4">Bảo chứng độc bản</span>
                                <h3 className="text-2xl font-serif font-bold text-charcoal mb-2">Chứng thư xác thực di sản (vật lý & số hóa)</h3>
                                <p className="text-xs text-muted leading-relaxed mb-6">
                                    Mọi cổ vật sau phiên đấu giá thành công sẽ đi kèm chứng thư vật lý đóng triện son quốc gia cùng mã kiểm định bảo mật trực tuyến độc quyền.
                                </p>
                                <div className="flex flex-wrap gap-4">
                                    <Link to="/ekyc" className="btn-luxury-dark text-xs">
                                        Xác thực danh tính eKYC
                                    </Link>
                                    <Link to="/auctions" className="btn-luxury-outline text-xs">
                                        Xem các bộ sưu tập
                                    </Link>
                                </div>
                            </div>
                            <div className="w-48 sm:w-56 aspect-[3/4] bg-white border border-borderline rounded-xl p-4 shadow-luxury flex flex-col justify-between text-center shrink-0">
                                <div className="border border-gold/40 rounded-lg p-3 h-full flex flex-col justify-between">
                                    <div className="text-[10px] text-gold-dark font-bold">Hội đồng di sản quốc gia</div>
                                    <div className="my-auto">
                                        <div className="w-10 h-10 rounded-full border border-seal text-seal mx-auto flex items-center justify-center font-serif text-xs font-bold rotate-[-12deg] mb-1">
                                            Chứng
                                        </div>
                                        <div className="text-[11px] font-serif font-bold text-charcoal">Chứng thư giám định</div>
                                        <div className="text-[8px] font-mono text-muted mt-1">NO. 2026-HERITAGE-VN</div>
                                    </div>
                                    <div className="text-[8px] text-muted">Curator authentic provenance</div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* 5. NEWSLETTER / BẢN TIN SƯU TẦM DI SẢN */}
            <section className="max-w-7xl mx-auto px-6 mb-16">
                <div className="bg-gradient-to-r from-mahogany-deep via-mahogany to-mahogany-deep text-parchment p-10 lg:p-14 rounded-2xl border border-gold/30 shadow-luxury-lg flex flex-col lg:flex-row items-center justify-between gap-8">
                    <div className="max-w-xl text-left">
                        <span className="text-xs text-gold font-bold block mb-2">Bản tin đấu giá định kỳ</span>
                        <h3 className="text-2xl sm:text-3xl font-serif text-white font-bold mb-2">Đăng ký nhận thư mời đấu giá kín</h3>
                        <p className="text-xs text-[#CFC7C0] leading-relaxed">
                            Nhận thông báo sớm nhất về các lô cổ vật hoàng gia và catalogue các phiên đấu giá độc quyền gửi thẳng vào hòm thư của bạn.
                        </p>
                    </div>

                    <div className="w-full lg:w-auto flex-1 max-w-md">
                        <form onSubmit={(e) => { e.preventDefault(); alert("Cảm ơn quý nhà sưu tập đã đăng ký bản tin của The Curator!"); }} className="flex flex-col sm:flex-row gap-2">
                            <input 
                                type="email" 
                                required
                                placeholder="Địa chỉ email của bạn..." 
                                className="bg-white/95 text-charcoal px-4 py-3 text-xs outline-none focus:ring-2 focus:ring-gold flex-1 rounded-lg placeholder-muted shadow-sm"
                            />
                            <button type="submit" className="bg-gold hover:bg-gold-bright text-mahogany-deep px-6 py-3 text-xs font-bold rounded-lg transition-all whitespace-nowrap shadow-md">
                                Đăng ký
                            </button>
                        </form>
                    </div>
                </div>
            </section>
        </div>
    );
}

