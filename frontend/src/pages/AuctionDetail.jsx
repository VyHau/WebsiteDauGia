import { useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { 
    Info, 
    ShieldCheck, 
    History, 
    Crown, 
    AlertTriangle, 
    Zap, 
    Clock, 
    ChevronDown, 
    ChevronUp, 
    X, 
    CheckCircle2,
    ArrowUpRight
} from 'lucide-react';
import client from '../api/client';

export default function AuctionDetail() {
    const { id } = useParams();
    const [auction, setAuction] = useState(null);
    const [bids, setBids] = useState([]);
    const [currentUser, setCurrentUser] = useState(null);
    const [bidAmount, setBidAmount] = useState(0);
    const [errorMsg, setErrorMsg] = useState("");
    const [successMsg, setSuccessMsg] = useState("");
    const [activeImage, setActiveImage] = useState("");
    const [timeLeft, setTimeLeft] = useState("");
    const [outbidAlert, setOutbidAlert] = useState(null);
    const [showFullHistory, setShowFullHistory] = useState(false);
    
    const ws = useRef(null);
    const currentUserRef = useRef(null);
    const bidsRef = useRef([]);
    const auctionRef = useRef(null);
    const outbidTimerRef = useRef(null);

    // Keep refs in sync for WebSocket callbacks
    useEffect(() => {
        currentUserRef.current = currentUser;
    }, [currentUser]);

    useEffect(() => {
        bidsRef.current = bids;
    }, [bids]);

    useEffect(() => {
        auctionRef.current = auction;
    }, [auction]);

    const loadData = () => {
        client.get(`/auctions/${id}`).then(res => {
            setAuction(res.data);
            const cover = res.data.images.find(img => img.is_cover)?.url || res.data.images[0]?.url;
            setActiveImage(cover);
            
            // Đề xuất mức giá tối thiểu = current_price + step_price
            setBidAmount(res.data.current_price + res.data.step_price);
        }).catch(err => console.error(err));

        client.get(`/auctions/${id}/bids`).then(res => {
            setBids(res.data);
        }).catch(err => console.error(err));

        client.get('/auth/me').then(res => {
            setCurrentUser(res.data);
        }).catch(() => {
            setCurrentUser(null);
        });
    };

    useEffect(() => {
        loadData();

        // Setup WebSocket for Live Bidding Stream & Realtime Alerts
        ws.current = new WebSocket(`ws://${window.location.hostname}:8000/auctions/ws/${id}`);
        ws.current.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                if (data.type === 'auction_started' || data.type === 'auction_ended') {
                    loadData();
                    return;
                }
                if (data.type === 'new_bid') {
                    // Kiểm tra xem người dùng hiện tại có vừa bị vượt giá hay không
                    const currUser = currentUserRef.current;
                    const prevBids = bidsRef.current;
                    const currAuc = auctionRef.current;

                    if (currUser && prevBids.length > 0) {
                        const wasLeading = prevBids[0].user_id === currUser.id;
                        if (wasLeading && data.bidder_id !== currUser.id) {
                            const step = currAuc?.step_price || 200;
                            const nextCounterBid = data.bid_amount + step;
                            setOutbidAlert({
                                bidder_name: data.bidder_name,
                                bid_amount: data.bid_amount,
                                counter_bid: nextCounterBid
                            });

                            // Tự động đóng popup thông báo sau đúng 5 giây
                            if (outbidTimerRef.current) clearTimeout(outbidTimerRef.current);
                            outbidTimerRef.current = setTimeout(() => {
                                setOutbidAlert(null);
                            }, 5000);
                        } else if (data.bidder_id === currUser.id) {
                            if (outbidTimerRef.current) clearTimeout(outbidTimerRef.current);
                            setOutbidAlert(null); // Đã đặt thành công dẫn đầu lại
                        }
                    }

                    // Tự động gia hạn thời gian nếu có anti-sniping
                    if (data.time_extended && data.new_end_time) {
                        setAuction(prev => prev ? ({ ...prev, end_time: data.new_end_time }) : prev);
                    }

                    loadData();
                }
            } catch (e) {
                console.error("WS parse error:", e);
            }
        };

        return () => {
             if (ws.current) ws.current.close();
             if (outbidTimerRef.current) clearTimeout(outbidTimerRef.current);
        };
    }, [id]);

    useEffect(() => {
        if (!auction || auction.status !== 'ACTIVE') {
             if (auction && auction.status === 'PENDING') setTimeLeft("Chưa bắt đầu");
             if (auction && (auction.status === 'ENDED' || auction.status === 'FAILED' || auction.status === 'CANCELLED')) {
                 setTimeLeft("Đã kết thúc");
             }
             return;
        }

        const updateTimer = () => {
            const end = new Date(auction.end_time).getTime();
            const now = new Date().getTime();
            const distance = end - now;

            if (distance < 0) {
                setTimeLeft("Đang chờ chốt phiên...");
            } else {
                const days = Math.floor(distance / (1000 * 60 * 60 * 24));
                const hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                const minutes = Math.floor((distance % (1000 * 60)) / (1000 * 60));
                const seconds = Math.floor((distance % (1000 * 60)) / 1000);
                
                let res = "";
                if (days > 0) res += `${days}d `;
                res += `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
                setTimeLeft(res);
            }
        };
        
        updateTimer();
        const timerId = setInterval(updateTimer, 1000);
        return () => clearInterval(timerId);
    }, [auction]);

    const formatBidTime = (dateStr) => {
        if (!dateStr) return "";
        const normalized = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T');
        const d = new Date(normalized);
        if (isNaN(d.getTime())) return dateStr;
        return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' ' + d.toLocaleDateString('vi-VN');
    };

    const formatTickerTime = (dateStr) => {
        if (!dateStr) return "";
        const normalized = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T');
        const d = new Date(normalized);
        if (isNaN(d.getTime())) return "";
        return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    };

    const handlePlaceBid = async (customAmount) => {
        setErrorMsg("");
        setSuccessMsg("");
        const amountToBid = customAmount !== undefined ? customAmount : bidAmount;

        try {
            await client.post(`/auctions/${id}/bid`, { bid_amount: amountToBid });
            setSuccessMsg(`Ra giá thành công: ${amountToBid.toLocaleString('vi-VN')} đ`);
            setOutbidAlert(null);
            loadData();
            setTimeout(() => setSuccessMsg(""), 4000);
        } catch (error) {
            setErrorMsg(error.response?.data?.detail || "Lỗi tham gia đấu giá");
        }
    };

    const handleQuickBid = (stepMultiplier) => {
        if (!auction) return;
        const newPrice = auction.current_price + (auction.step_price * stepMultiplier);
        setBidAmount(newPrice);
    };

    if (!auction) return (
        <div className="min-h-[60vh] flex flex-col items-center justify-center p-20 text-center uppercase tracking-widest text-muted">
            <div className="w-8 h-8 border-2 border-mahogany border-t-transparent rounded-full animate-spin mb-4"></div>
            Đang truy xuất Hồ sơ Hiện vật & Phòng Đấu Giá...
        </div>
    );

    // Xác định trạng thái người dùng
    const topBid = bids.length > 0 ? bids[0] : null;
    const isLeading = currentUser && topBid && topBid.user_id === currentUser.id;
    const hasParticipated = currentUser && bids.some(b => b.user_id === currentUser.id);
    const isOutbidState = hasParticipated && !isLeading;

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 animate-fade-in relative">
            {/* FLOATING TOAST POPUP — Trượt từ bên phải màn hình khi bị vượt giá, tự đóng sau 3s */}
            {outbidAlert && (
                <div className="fixed top-24 right-6 z-50 animate-slide-in-right max-w-sm w-full bg-white/95 backdrop-blur-md border border-amber-400/80 shadow-2xl rounded-lg overflow-hidden ring-1 ring-black/5">
                    <div className="p-4">
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                                <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center shrink-0 mt-0.5 border border-amber-300">
                                    <AlertTriangle className="w-4 h-4 text-amber-700" />
                                </div>
                                <div>
                                    <h5 className="text-xs font-bold text-amber-950 uppercase tracking-wider mb-1">
                                        Bạn vừa bị vượt giá!
                                    </h5>
                                    <p className="text-xs text-charcoal/80 leading-snug">
                                        Nhà sưu tập <strong className="text-charcoal font-semibold">{outbidAlert.bidder_name}</strong> vừa trả <strong className="text-mahogany font-mono">{outbidAlert.bid_amount.toLocaleString('vi-VN')} đ</strong>.
                                    </p>
                                </div>
                            </div>
                            <button 
                                onClick={() => {
                                    if (outbidTimerRef.current) clearTimeout(outbidTimerRef.current);
                                    setOutbidAlert(null);
                                }} 
                                className="text-muted hover:text-charcoal p-1 transition-colors rounded hover:bg-parchment"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="mt-3 pt-2.5 border-t border-borderline/80 flex items-center justify-between gap-2">
                            <span className="text-[10px] text-muted italic">Tự đóng sau 5s</span>
                            <button 
                                onClick={() => {
                                    handlePlaceBid(outbidAlert.counter_bid);
                                    if (outbidTimerRef.current) clearTimeout(outbidTimerRef.current);
                                    setOutbidAlert(null);
                                }}
                                className="bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white text-[11px] font-bold uppercase tracking-wider px-3.5 py-1.5 rounded-sm flex items-center gap-1.5 transition-all shadow-sm active:scale-95"
                            >
                                <span>Phản hồi {outbidAlert.counter_bid.toLocaleString('vi-VN')} đ</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>
                    {/* Progress bar chạy trong 5 giây */}
                    <div className="h-1 bg-amber-100 w-full">
                        <div className="h-full bg-amber-500 animate-shrink-5s"></div>
                    </div>
                </div>
            )}

            {/* Breadcrumb cao cấp */}
            <div className="text-[11px] tracking-widest uppercase text-muted mb-6 flex items-center gap-2">
                <Link to="/" className="hover:text-gold-dark transition-colors font-semibold">Trang Chủ</Link> 
                <span className="text-muted/40">/</span>
                <Link to="/auctions" className="hover:text-gold-dark transition-colors font-semibold">Bộ Sưu Tập</Link> 
                <span className="text-muted/40">/</span>
                <span className="text-charcoal font-bold font-serif">{auction.product_name}</span>
            </div>

            {/* LIVE BID TICKER BANNER — Thẳng hàng 1 dòng, màu kính mờ blur sang trọng */}
            {bids.length > 0 && (
                <div className="mb-8 overflow-hidden rounded-full border border-gold/35 bg-[#231B15]/60 backdrop-blur-md shadow-luxury flex items-center h-10 select-none group">
                    {/* Badge Trực Tiếp mềm mại bên trái */}
                    <div className="shrink-0 flex items-center gap-2 pl-4 pr-3.5 h-full bg-gold/15 border-r border-gold/30 text-gold font-bold text-[10px] uppercase tracking-wider whitespace-nowrap">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                        <span>Trực Tiếp</span>
                    </div>

                    {/* Vùng cuộn marquee mượt mà, TUYỆT ĐỐI KHÔNG XUỐNG DÒNG */}
                    <div className="relative flex-1 overflow-hidden h-full flex items-center">
                        {/* Gradient bóng mờ 2 rìa che dần nhẹ nhàng */}
                        <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-[#231B15]/40 to-transparent z-10 pointer-events-none"></div>
                        <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[#231B15]/40 to-transparent z-10 pointer-events-none"></div>
                        
                        {/* Ticker items — flex row, nowrap, items-center */}
                        <div className="animate-marquee h-full flex items-center whitespace-nowrap">
                            {(bids.length < 5 ? [...bids, ...bids, ...bids, ...bids] : [...bids, ...bids]).map((bid, idx) => {
                                const isTop = idx % bids.length === 0;
                                return (
                                    <div key={`${bid.id}-${idx}`} className="inline-flex items-center gap-2 mr-10 whitespace-nowrap shrink-0 text-xs text-parchment/90">
                                        {isTop ? (
                                            <span className="inline-flex items-center gap-1 bg-gold/25 text-gold border border-gold/50 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider whitespace-nowrap">
                                                <Crown className="w-2.5 h-2.5 text-gold shrink-0" /> Dẫn đầu
                                            </span>
                                        ) : (
                                            <span className="text-gold/40 text-[10px]">•</span>
                                        )}
                                        <span className="font-serif font-semibold text-white whitespace-nowrap">
                                            {bid.bidder_name}
                                        </span>
                                        <span className="text-[10px] text-parchment/60 whitespace-nowrap">trả</span>
                                        <span className="font-mono font-bold text-xs text-gold whitespace-nowrap">
                                            {bid.bid_amount.toLocaleString('vi-VN')} đ
                                        </span>
                                        <span className="text-[10px] font-mono text-parchment/50 whitespace-nowrap">
                                            ({formatTickerTime(bid.bid_time)})
                                        </span>
                                        <span className="text-gold/25 text-[10px] ml-2">◆</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Tổng số lượt đấu giá bên phải */}
                    <div className="hidden sm:flex shrink-0 items-center gap-1.5 px-4 h-full border-l border-gold/20 text-[10px] text-parchment/70 font-mono whitespace-nowrap">
                        <History className="w-3 h-3 text-gold" />
                        <span>{bids.length} lượt</span>
                    </div>
                </div>
            )}

            {/* Layout chính 2 cột: Trưng bày Hiện Vật (Trái) & Bàn Điều Khiển Bidding Cockpit (Phải) */}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start mb-16">
                
                {/* CỘT TRÁI (col-span-7): Trưng bày tác phẩm & Thông tin thẩm định */}
                <div className="lg:col-span-7 space-y-8">
                    {/* Visuals Gallery */}
                    <div className="flex flex-col-reverse md:flex-row gap-4">
                        {/* Thumbnails */}
                        <div className="flex md:flex-col gap-3 overflow-x-auto md:w-24 shrink-0 pb-2 md:pb-0">
                            {auction.images.map((img, idx) => (
                                <button 
                                    key={idx} 
                                    onClick={() => setActiveImage(img.url)} 
                                    className={`aspect-square bg-[#EFEAE2] border-2 transition-all rounded-sm overflow-hidden p-1 ${activeImage === img.url ? 'border-gold shadow-md scale-95' : 'border-borderline/80 opacity-75 hover:opacity-100 hover:border-gold/50'}`}
                                >
                                    <img src={img.url} className="w-full h-full object-contain mix-blend-multiply" alt="Góc chụp tác phẩm" />
                                </button>
                            ))}
                        </div>
                        {/* Main Stage */}
                        <div className="bg-gradient-to-b from-[#FAF7F2] via-[#EFEAE2] to-[#E5DFD5] w-full aspect-[4/5] relative border-2 border-borderline shadow-luxury rounded-sm overflow-hidden flex items-center justify-center p-6">
                            {/* Decorative museum corner markers */}
                            <div className="absolute top-3 left-3 border-l-2 border-t-2 border-gold/60 w-5 h-5 pointer-events-none"></div>
                            <div className="absolute top-3 right-3 border-r-2 border-t-2 border-gold/60 w-5 h-5 pointer-events-none"></div>
                            <div className="absolute bottom-3 left-3 border-l-2 border-b-2 border-gold/60 w-5 h-5 pointer-events-none"></div>
                            <div className="absolute bottom-3 right-3 border-r-2 border-b-2 border-gold/60 w-5 h-5 pointer-events-none"></div>

                            {activeImage && (
                                <img src={activeImage} className="w-full h-full object-contain mix-blend-multiply drop-shadow-2xl transition-all duration-500 hover:scale-105" alt={auction.product_name} />
                            )}
                            <div className="absolute top-4 left-4 bg-mahogany-deep text-parchment text-[9px] tracking-widest uppercase font-mono font-bold px-3 py-1 shadow-sm rounded-sm">
                                LÔ VẬT #{auction.id.split('-')[0].toUpperCase()}
                            </div>
                            <div className="absolute top-4 right-4 shadow-sm">
                                {auction.status === 'ACTIVE' ? (
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 text-[9px] uppercase font-bold tracking-widest bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-sm">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                        Đang Đấu Giá
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 text-[9px] uppercase font-bold tracking-widest bg-white border border-borderline text-charcoal rounded-sm">
                                        {auction.status}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Thẻ Chứng thực & Nguồn gốc xuất xứ */}
                    <div className="border border-borderline bg-white p-7 rounded-sm shadow-luxury">
                        <div className="flex items-center justify-between mb-5 border-b border-borderline pb-4">
                            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-gold-dark">
                                <ShieldCheck className="w-4 h-4 text-gold" />
                                <span>Hồ Sơ Giám Định & Xuất Xứ Hiện Vật</span>
                            </div>
                            <span className="seal-stamp text-[9px] py-0.5 px-2">CHỨNG THỰC BẢO TÀNG</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 mb-6">
                            <div>
                                <p className="text-[10px] uppercase tracking-widest text-muted mb-1 font-bold">Nguồn gốc xuất xứ</p>
                                <p className="text-sm font-semibold text-charcoal font-serif">{auction.origin || "Cổ vật Á Đông"}</p>
                            </div>
                            <div>
                                <p className="text-[10px] uppercase tracking-widest text-muted mb-1 font-bold">Tình trạng vật lý</p>
                                <p className="text-sm font-semibold text-charcoal">{auction.condition || "Nguyên bản hoàn hảo"}</p>
                            </div>
                            <div>
                                <p className="text-[10px] uppercase tracking-widest text-muted mb-1 font-bold">Mã Lưu Trữ Di Sản</p>
                                <p className="text-sm font-mono text-mahogany font-bold">{auction.id.slice(0, 8).toUpperCase()}</p>
                            </div>
                        </div>

                        {/* Quy trình kiểm định 3 khâu */}
                        <div className="pt-4 border-t border-borderline/80 grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px] text-muted">
                            <div className="flex items-center gap-2 bg-parchment/60 p-2 rounded-sm border border-borderline/60">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Hiển vi quang học men</span>
                            </div>
                            <div className="flex items-center gap-2 bg-parchment/60 p-2 rounded-sm border border-borderline/60">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Quang phổ huỳnh quang XRF</span>
                            </div>
                            <div className="flex items-center gap-2 bg-parchment/60 p-2 rounded-sm border border-borderline/60">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Hồ sơ mẫu vật hoàng cung</span>
                            </div>
                        </div>
                    </div>

                    {/* Mô tả chi tiết tác phẩm */}
                    <div className="border border-borderline bg-white p-7 rounded-sm shadow-luxury">
                        <h3 className="font-serif text-xl text-charcoal font-bold mb-3">Mô tả Di vật</h3>
                        <p className="text-muted text-sm leading-relaxed whitespace-pre-line font-light">{auction.description || "Hiện vật được lưu giữ và bảo quản trong điều kiện khí hậu tiêu chuẩn bảo tàng. Các chi tiết hoa văn sắc nét mang đậm phong cách mỹ thuật cổ điển."}</p>
                    </div>

                    {/* Cam kết Ký quỹ & Bảo đảm Escrow */}
                    <div className="bg-gradient-to-r from-[#FAF7F2] to-[#F2EDE4] border border-gold/40 p-6 rounded-sm flex items-start gap-4 shadow-sm">
                        <div className="w-10 h-10 rounded-sm bg-mahogany flex items-center justify-center text-gold shrink-0 mt-0.5 shadow-sm">
                            <ShieldCheck className="w-5 h-5 text-gold" />
                        </div>
                        <div>
                            <h4 className="font-serif text-charcoal text-sm font-bold mb-1">Giao dịch được bảo hộ qua Escrow Protocol</h4>
                            <p className="text-xs text-muted leading-relaxed font-light">
                                Toàn bộ số tiền đặt cọc và tiền thanh toán trúng đấu giá được phong tỏa an toàn trong hệ thống ví ký quỹ. Sàn chỉ chuyển tiền cho chủ sở hữu sau khi người thắng cuộc kiểm định và ký biên bản tiếp nhận vật phẩm nguyên vẹn.
                            </p>
                        </div>
                    </div>
                </div>

                {/* CỘT PHẢI (col-span-5 - STICKY): BÀN ĐIỀU KHIỂN ĐẤU GIÁ (LIVE BIDDING COCKPIT) */}
                <div className="lg:col-span-5 sticky top-24 space-y-6">
                    
                    {/* Tiêu đề & Thông tin cơ bản */}
                    <div className="bg-white border border-borderline p-6 rounded-sm shadow-luxury">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[10px] uppercase tracking-widest text-gold-dark font-bold flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                                Phiên Đấu Giá Trực Tiếp
                            </span>
                            <span className="text-[10px] font-mono text-muted bg-parchment px-2 py-0.5 border border-borderline rounded-sm">
                                LÔ #{auction.id.slice(0, 8).toUpperCase()}
                            </span>
                        </div>
                        <h1 className="text-2xl md:text-3xl font-serif text-charcoal leading-snug font-bold mb-2">{auction.product_name}</h1>
                        <p className="text-xs text-muted">Ủy thác giám định bởi: <span className="font-semibold text-charcoal">{auction.seller?.name || "Nhà sưu tập uy tín"}</span></p>
                    </div>



                    {/* BÀN ĐIỀU KHIỂN ĐẤU GIÁ CHÍNH (THE CONSOLE) */}
                    <div className="bg-white border-2 border-gold/30 p-7 rounded-sm shadow-luxury-lg relative overflow-hidden">
                        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-gold-dark via-gold to-gold-dark"></div>

                        {/* Status Header: Giá hiện tại & Đồng hồ */}
                        <div className="flex justify-between items-start border-b border-borderline pb-5 mb-5">
                            <div>
                                <p className="text-[10px] uppercase tracking-widest text-muted font-bold mb-1">Mức giá hiện hành</p>
                                <p className="text-3xl md:text-4xl font-serif font-bold text-mahogany tracking-tight">
                                    {auction.current_price.toLocaleString('vi-VN')} <span className="text-sm font-sans font-normal text-muted">đ</span>
                                </p>
                            </div>
                            <div className="text-right">
                                <p className="text-[10px] uppercase tracking-widest text-gold-dark font-bold mb-1 flex items-center justify-end gap-1">
                                    <Clock className="w-3 h-3 text-gold" /> Còn lại
                                </p>
                                <span className="inline-flex items-center gap-1.5 bg-[#231B15] border border-gold/40 px-3.5 py-1.5 text-xs font-mono font-bold text-gold shadow-sm rounded-sm tracking-wider">
                                    {timeLeft}
                                </span>
                            </div>
                        </div>

                        {/* Huy hiệu trạng thái người dùng (Personalized Badge) */}
                        <div className="mb-6">
                            {isLeading ? (
                                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-sm text-xs flex items-center gap-2 font-medium shadow-sm">
                                    <Crown className="w-4 h-4 text-emerald-600 shrink-0" />
                                    <span>Bạn đang là người <strong>giữ mức giá cao nhất</strong> (Dẫn đầu)!</span>
                                </div>
                            ) : isOutbidState ? (
                                <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-2.5 rounded-sm text-xs flex items-center gap-2 font-medium shadow-sm">
                                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                    <span>Bạn đã bị vượt giá! Hãy ra giá mới để giành lại vị trí dẫn đầu.</span>
                                </div>
                            ) : topBid ? (
                                <div className="text-xs text-muted flex items-center justify-between bg-parchment/60 p-3 rounded-sm border border-borderline">
                                    <span>Đang dẫn đầu sàn:</span>
                                    <span className="font-semibold text-charcoal flex items-center gap-1.5">
                                        <Crown className="w-3.5 h-3.5 text-gold" /> {topBid.bidder_name}
                                    </span>
                                </div>
                            ) : (
                                <div className="text-xs text-muted italic bg-parchment/60 p-3 rounded-sm border border-borderline">
                                    Chưa có ai đặt giá. Hãy là người đầu tiên khai mạc phiên!
                                </div>
                            )}
                        </div>


                        {/* THAO TÁC ĐẶT GIÁ (Nếu phiên đang ACTIVE) */}

                        {auction.status === 'ACTIVE' ? (
                            <div className="space-y-4">
                                {/* NÚT TRẢ GIÁ NHANH (QUICK BID CHIPS) */}
                                <div>
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-[10px] uppercase tracking-wider text-muted font-bold flex items-center gap-1">
                                            <Zap className="w-3 h-3 text-gold" /> Trả giá nhanh (+ bước giá {auction.step_price.toLocaleString('vi-VN')} đ):
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2">
                                        {[1, 2, 3].map((step) => {
                                            const calcAmount = auction.current_price + (auction.step_price * step);
                                            const isSelected = bidAmount === calcAmount;
                                            return (
                                                <button
                                                    key={step}
                                                    type="button"
                                                    onClick={() => handleQuickBid(step)}
                                                    className={`py-2 px-1 text-center border rounded-sm transition-all text-xs ${
                                                        isSelected 
                                                            ? 'border-gold bg-gradient-to-r from-gold via-gold-bright to-gold text-mahogany-deep font-bold shadow-sm' 
                                                            : 'border-borderline bg-parchment hover:border-gold/60 text-charcoal font-medium hover:bg-white'
                                                    }`}
                                                >
                                                    <div className="text-[8.5px] uppercase tracking-widest text-muted">+{step} bước</div>
                                                    <div className="font-mono font-semibold text-[11px]">{calcAmount.toLocaleString('vi-VN')} đ</div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Ô TÙY CHỈNH MỨC GIÁ */}
                                <div>
                                    <p className="text-[10px] uppercase tracking-wider text-muted mb-1 font-bold">Số tiền tham gia đặt giá:</p>
                                    <div className="flex items-center border border-borderline bg-parchment/40 rounded-sm h-12 shadow-inner focus-within:border-gold transition-colors">
                                        <button 
                                            type="button"
                                            onClick={() => setBidAmount(prev => Math.max(auction.current_price + auction.step_price, prev - auction.step_price))} 
                                            className="px-4 text-muted hover:text-mahogany font-bold text-lg select-none"
                                        >
                                            —
                                        </button>
                                        <input 
                                            type="number" 
                                            className="flex-1 text-center outline-none bg-transparent font-mono text-base font-bold text-charcoal"
                                            value={bidAmount}
                                            onChange={e => setBidAmount(Number(e.target.value))}
                                        />
                                        <button 
                                            type="button"
                                            onClick={() => setBidAmount(prev => prev + auction.step_price)} 
                                            className="px-4 text-muted hover:text-mahogany font-bold text-lg select-none"
                                        >
                                            +
                                        </button>
                                    </div>
                                </div>

                                {/* Thông báo Lỗi / Thành công */}
                                {errorMsg && (
                                    <p className="text-xs text-red-700 bg-red-50 p-2.5 border border-red-200 rounded-sm flex items-center gap-1.5">
                                        <Info className="w-4 h-4 shrink-0 text-red-600" /> 
                                        <span>{errorMsg}</span>
                                    </p>
                                )}
                                {successMsg && (
                                    <p className="text-xs text-emerald-800 bg-emerald-50 p-2.5 border border-emerald-200 rounded-sm flex items-center gap-1.5">
                                        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" /> 
                                        <span>{successMsg}</span>
                                    </p>
                                )}

                                {/* NÚT XÁC NHẬN RA GIÁ TO ĐẬM */}
                                <button 
                                    onClick={() => handlePlaceBid()} 
                                    className="w-full bg-gradient-to-r from-mahogany via-mahogany-dark to-mahogany hover:from-gold hover:via-gold-bright hover:to-gold hover:text-mahogany-deep text-white h-13 py-3.5 rounded-sm text-xs font-bold uppercase tracking-widest shadow-md hover:shadow-gold/20 transition-all active:scale-[0.99] flex items-center justify-center gap-2"
                                >
                                    <span>Xác nhận Ra Giá {bidAmount.toLocaleString('vi-VN')} đ</span>
                                    <ArrowUpRight className="w-4 h-4" />
                                </button>

                                <div className="text-[10px] text-muted flex items-center justify-between pt-1">
                                    <span>Cọc bảo đảm: <strong className="text-charcoal">{auction.deposit_amount.toLocaleString('vi-VN')} đ</strong></span>
                                    <span className="flex items-center gap-1 text-gold-dark font-medium"><ShieldCheck className="w-3.5 h-3.5 text-gold" /> Hoàn cọc 100% nếu không trúng</span>
                                </div>
                            </div>
                        ) : (
                            <div className="py-8 text-center border border-dashed border-borderline bg-parchment/40 rounded-sm">
                                <p className="text-xs tracking-widest uppercase text-muted font-bold">Phiên này không khả dụng để đặt giá</p>
                            </div>
                        )}

                    </div>
                </div>

            </div>

            {/* PHẦN DƯỚI TRANG: TAB KIỂM TOÁN LỊCH SỬ HOÀN CHỈNH (EXPANDABLE AUDIT LOG) */}
            <div className="border-t border-borderline pt-8">
                <button 
                    onClick={() => setShowFullHistory(prev => !prev)} 
                    className="flex items-center justify-between w-full py-4 px-6 bg-white border border-borderline hover:border-charcoal/30 transition-colors"
                >
                    <div className="flex items-center gap-2">
                        <History className="w-4 h-4 text-muted" />
                        <span className="text-xs uppercase tracking-widest font-bold text-charcoal">
                            Hồ Sơ Lưu Trữ Đấu Giá Hoàn Chỉnh (Audit Log)
                        </span>
                        <span className="text-xs text-muted font-mono">({bids.length} giao dịch)</span>
                    </div>
                    {showFullHistory ? <ChevronUp className="w-4 h-4 text-muted" /> : <ChevronDown className="w-4 h-4 text-muted" />}
                </button>

                {showFullHistory && (
                    <div className="bg-white border-x border-b border-borderline p-6 transition-all">
                        <table className="w-full text-left text-xs">
                            <thead>
                                <tr className="border-b border-borderline text-[10px] uppercase tracking-widest text-muted">
                                    <th className="py-3 font-normal">Nhà sưu tập</th>
                                    <th className="py-3 font-normal">Số tiền</th>
                                    <th className="py-3 font-normal text-right">Khung giờ hệ thống</th>
                                </tr>
                            </thead>
                            <tbody>
                                {bids.map((bid, idx) => (
                                    <tr key={bid.id} className={`border-b border-borderline/40 ${idx === 0 ? 'bg-gold/5 font-semibold' : ''}`}>
                                        <td className="py-3 font-serif flex items-center gap-2">
                                            {bid.bidder_name}
                                            {bid.user_id === currentUser?.id && <span className="text-[9px] bg-charcoal text-white px-1.5 py-0.5 rounded font-sans">Bạn</span>}
                                            {idx === 0 && <span className="text-[9px] text-gold font-sans uppercase">Cao nhất</span>}
                                        </td>
                                        <td className="py-3 font-mono font-bold text-charcoal">{bid.bid_amount.toLocaleString('vi-VN')} đ</td>
                                        <td className="py-3 text-right text-muted">{formatBidTime(bid.bid_time)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

        </div>
    );
}
