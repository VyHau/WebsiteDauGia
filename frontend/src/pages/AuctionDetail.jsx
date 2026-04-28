import { useEffect, useState, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { Info, ShieldCheck, History } from 'lucide-react';
import client from '../api/client';

export default function AuctionDetail() {
    const { id } = useParams();
    const [auction, setAuction] = useState(null);
    const [bids, setBids] = useState([]);
    const [bidAmount, setBidAmount] = useState(0);
    const [errorMsg, setErrorMsg] = useState("");
    const [activeImage, setActiveImage] = useState("");
    const [timeLeft, setTimeLeft] = useState("");
    const ws = useRef(null);

    const loadData = () => {
        client.get(`/auctions/${id}`).then(res => {
            setAuction(res.data);
            const cover = res.data.images.find(img => img.is_cover)?.url || res.data.images[0]?.url;
            setActiveImage(cover);
            
            // Theo thuật toán backend gốc, step_price = bid phải lớn hơn current_price + step
            setBidAmount(res.data.current_price + res.data.step_price);
        }).catch(err => console.error(err));

        client.get(`/auctions/${id}/bids`).then(res => {
            setBids(res.data);
        }).catch(err => console.error(err));
    };

    useEffect(() => {
        loadData();
        // Setup Native WebSockets for heartbeat & live feed
        ws.current = new WebSocket(`ws://localhost:8000/auctions/ws/${id}`);
        ws.current.onmessage = (event) => {
            const data = JSON.parse(event.data);
            if (data.type === 'new_bid') {
                loadData();
            }
        };
        return () => {
             if (ws.current) ws.current.close();
        }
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
                const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
                const seconds = Math.floor((distance % (1000 * 60)) / 1000);
                
                setTimeLeft(`${days} ngày ${hours}h ${minutes}m ${seconds}s`);
            }
        };
        
        updateTimer();
        const timerId = setInterval(updateTimer, 1000);
        return () => clearInterval(timerId);
    }, [auction]);

    const handlePlaceBid = async () => {
        setErrorMsg("");
        try {
            await client.post(`/auctions/${id}/bid`, { bid_amount: bidAmount });
            // API return 200, wait for WS to broadcast update
        } catch (error) {
            setErrorMsg(error.response?.data?.detail || "Lỗi tham gia đấu giá");
        }
    };

    if (!auction) return <div className="p-20 text-center uppercase tracking-widest text-muted">Đang truy xuất Hồ sơ Hiện vật...</div>;

    return (
        <div className="max-w-7xl mx-auto px-6 py-12">
            {/* Breadcrumb */}
            <div className="text-[10px] tracking-widest uppercase text-muted mb-12 flex items-center gap-2">
                <span>Trang Chủ</span> <span>/</span>
                <span>Bộ Sưu Tập</span> <span>/</span>
                <span className="text-charcoal font-bold">{auction.product_name}</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-16 mb-24">
                {/* Visuals - Left column */}
                <div className="lg:col-span-7 flex flex-col-reverse md:flex-row gap-6">
                    {/* Thumbnails */}
                    <div className="flex md:flex-col gap-4 overflow-x-auto md:w-24 shrink-0">
                        {auction.images.map((img, idx) => (
                            <button key={idx} onClick={() => setActiveImage(img.url)} className={`aspect-square bg-borderline/20 border-2 ${activeImage === img.url ? 'border-mahogany' : 'border-transparent'} transition-all`}>
                                <img src={img.url} className="w-full h-full object-cover mix-blend-multiply" />
                            </button>
                        ))}
                    </div>
                    {/* Main Stage */}
                    <div className="bg-[#EFEBE4] w-full aspect-[4/5] relative">
                         {activeImage && <img src={activeImage} className="w-full h-full object-cover mix-blend-multiply" />}
                         <div className="absolute top-4 left-4 bg-white/80 px-3 py-1 font-bold tracking-widest text-[10px] uppercase text-charcoal">
                             {auction.status}
                         </div>
                    </div>
                </div>

                {/* Info Panel - Right column */}
                <div className="lg:col-span-5">
                    <h1 className="text-3xl md:text-5xl font-serif mb-6 text-charcoal">{auction.product_name}</h1>
                    <p className="text-muted text-sm leading-relaxed mb-8">{auction.description}</p>
                    
                    <div className="border-y border-borderline py-8 mb-8 grid grid-cols-2 gap-y-6">
                        <div>
                            <p className="text-[10px] uppercase tracking-widest text-muted mb-1">Nguồn gốc xuất xứ</p>
                            <p className="text-sm font-semibold">{auction.origin}</p>
                        </div>
                        <div>
                            <p className="text-[10px] uppercase tracking-widest text-muted mb-1">Tình trạng vật lý</p>
                            <p className="text-sm font-semibold">{auction.condition || "Không xác định"}</p>
                        </div>
                        <div>
                            <p className="text-[10px] uppercase tracking-widest text-muted mb-1">Mã định danh Lưu trữ</p>
                            <p className="text-sm font-serif">{auction.id.split('-')[0].toUpperCase()}</p>
                        </div>
                    </div>

                    <div className="bg-parchment p-8 border border-borderline relative mb-8">
                        <div className="flex justify-between items-end mb-6">
                             <div>
                                 <p className="text-[10px] uppercase tracking-widest text-muted mb-1">Mức giá hiện hành</p>
                                 <p className="text-3xl font-semibold text-charcoal">{auction.current_price.toLocaleString('vi-VN')} đ</p>
                             </div>
                             <div className="text-right">
                                 <p className="text-[10px] uppercase tracking-widest text-gold mb-1 font-bold">Thời gian còn lại</p>
                                 <p className="text-sm font-semibold text-charcoal bg-white px-3 py-1 border border-borderline inline-block shadow-sm tracking-widest">{timeLeft}</p>
                             </div>
                        </div>

                        {auction.status === 'ACTIVE' ? (
                            <div className="space-y-4">
                                <div className="flex items-center border border-borderline bg-white h-12">
                                     <button onClick={() => setBidAmount(prev => Math.max(auction.current_price + auction.step_price, prev - auction.step_price))} className="px-4 text-muted hover:text-mahogany font-bold">—</button>
                                     <input 
                                         type="number" 
                                         className="flex-1 text-center outline-none bg-transparent font-medium"
                                         value={bidAmount}
                                         onChange={e => setBidAmount(Number(e.target.value))}
                                     />
                                     <button onClick={() => setBidAmount(prev => prev + auction.step_price)} className="px-4 text-muted hover:text-mahogany font-bold">+</button>
                                </div>
                                {errorMsg && <p className="text-xs text-red-700 italic flex items-center gap-1"><Info className="w-3 h-3"/> {errorMsg}</p>}
                                <button onClick={handlePlaceBid} className="w-full bg-mahogany text-white h-12 text-xs font-bold uppercase tracking-widest hover:bg-mahogany-dark transition-colors">
                                    Xác nhận Đặt Giá
                                </button>
                                <p className="text-[10px] flex items-center justify-center gap-1 text-muted"><ShieldCheck className="w-3 h-3 text-gold" /> Mọi giao dịch được bảo vệ và xử lý qua Escrow Protocol.</p>
                            </div>
                        ) : (
                            <div className="py-4 text-center border border-dashed border-borderline">
                                <p className="text-xs tracking-widest uppercase text-muted">Phiên này không khả dụng để đặt giá</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Lịch sử đặt giá */}
            <div className="border-t border-borderline pt-16">
                 <div className="flex items-center gap-2 mb-8">
                     <History className="w-5 h-5 text-muted" />
                     <h3 className="text-xl font-serif text-charcoal">Hồ Sơ Đấu Giá Công Khai</h3>
                 </div>
                 
                 <table className="w-full text-left text-sm">
                     <thead>
                         <tr className="border-b border-borderline text-[10px] uppercase tracking-widest text-muted">
                             <th className="py-4 font-normal">Nhà sưu tập ủy quyền</th>
                             <th className="py-4 font-normal">Số tiền đấu giá</th>
                             <th className="py-4 font-normal text-right">Khung giờ hệ thống</th>
                         </tr>
                     </thead>
                     <tbody>
                         {bids.map(bid => (
                             <tr key={bid.id} className="border-b border-borderline/50 hover:bg-white/50 transition-colors">
                                 <td className="py-4 font-serif text-charcoal">{bid.bidder_name}</td>
                                 <td className="py-4 font-semibold">{bid.bid_amount.toLocaleString('vi-VN')} đ</td>
                                 <td className="py-4 text-right text-muted">{new Date(bid.bid_time).toLocaleString('vi-VN')}</td>
                             </tr>
                         ))}
                         {bids.length === 0 && (
                             <tr>
                                 <td colSpan="3" className="py-12 text-center text-muted italic text-[11px]">Chưa có hồ sơ giao dịch nào được ghi nhận. Hệ thống đang sẵn sàng.</td>
                             </tr>
                         )}
                     </tbody>
                 </table>
            </div>
        </div>
    );
}
