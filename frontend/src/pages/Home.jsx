import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import client from '../api/client';
import AuctionCard from '../components/AuctionCard';

export default function Home() {
    const [auctions, setAuctions] = useState([]);
    const [categories, setCategories] = useState([]);
    const [searchParams, setSearchParams] = useSearchParams();
    
    // Lấy query từ URL
    const currentStatus = searchParams.get('status') || '';
    const currentCategory = searchParams.get('category_id') || '';

    useEffect(() => {
        // Load danh mục để render Sidebar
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
            {/* Banner & Giới Thiệu */}
            <div className="bg-[#2D2A26] text-parchment py-24 px-6 overflow-hidden">
                <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center gap-16 relative">
                    <div className="w-full md:w-1/2 z-10 relative">
                        <h1 className="text-5xl md:text-7xl font-serif mb-6 text-parchment tracking-tight leading-[1.1]">Trạm Dừng<br/><i className="text-gold">của</i> Di Sản</h1>
                        <p className="text-[10px] tracking-widest uppercase mb-8 leading-loose text-gold font-bold">THE CURATOR AUCTION HOUSE</p>
                        <p className="text-sm leading-relaxed text-[#D4CFC9] mb-8 text-justify font-light">
                            Nơi giao thoa giữa không gian và chiều dài lịch sử. Chúng tôi kết nối những nhà sưu tầm sành sỏi nhất toàn cầu bằng các hiện vật gốm sứ hoa văn quý phái, đồ cổ triều Nguyễn, và các tác phẩm nghệ thuật vô giá qua nhiều thế kỷ. Mọi hiện vật đều được giám định độc lập để đảm bảo dòng chảy tinh hoa nguyên bản nhất.
                        </p>
                        <div className="flex gap-6">
                            <span className="border-b border-white/20 text-white font-bold uppercase tracking-widest text-[9px] pb-1">Đấu giá Công khai & Minh bạch</span>
                            <span className="border-b border-white/20 text-white font-bold uppercase tracking-widest text-[9px] pb-1">Thanh Toán Escrow Bảo mật</span>
                        </div>
                    </div>
                    
                    <div className="w-full md:w-1/2 relative h-[450px] hidden md:block">
                        <img src="https://images.unsplash.com/photo-1614212558667-1eaeb1afbe81?q=80&w=600" alt="Antique Vase" className="absolute top-0 right-10 w-56 h-72 object-cover shadow-[0_20px_50px_rgba(0,0,0,0.5)] border-[6px] border-white/90 scale-105 z-20" />
                        <img src="https://images.unsplash.com/photo-1596484552834-6a58f850e0a1?q=80&w=600" alt="Vintage Pot" className="absolute bottom-0 left-12 w-64 h-64 object-cover shadow-[0_20px_50px_rgba(0,0,0,0.5)] border-[6px] border-white z-10 brightness-90" />
                        <div className="absolute top-1/2 left-1/4 w-48 h-48 bg-gold/20 backdrop-blur-sm rounded-full blur-[60px] -z-10"></div>
                    </div>
                </div>
            </div>

            {/* Phần Đấu Giá */}
            <div className="max-w-7xl mx-auto px-6 py-20" id="auction-floor">
                 <div className="mb-16 border-b border-borderline pb-6 flex justify-between items-end">
                     <div>
                         <h2 className="text-4xl font-serif mb-2 text-charcoal">Sàn Giao Dịch</h2>
                         <p className="text-muted text-[10px] uppercase tracking-widest">Tuyển tập những tác phẩm được chọn lọc khắt khe</p>
                     </div>
                 </div>
                 
                 <div className="flex flex-col md:flex-row gap-16">
                     {/* Sidebar Lọc */}
                     <div className="w-full md:w-1/4">
                         <div className="sticky top-28 space-y-12">
                             <div>
                                 <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6">Trạng thái</h3>
                                 <ul className="space-y-4 text-xs tracking-widest uppercase text-charcoal">
                                     <li><button onClick={() => updateFilter('status', '')} className={currentStatus === '' ? "text-gold font-bold" : "hover:text-gold transition-colors"}>Tất cả</button></li>
                                     <li><button onClick={() => updateFilter('status', 'ACTIVE')} className={currentStatus === 'ACTIVE' ? "text-gold font-bold" : "hover:text-gold transition-colors"}>Đang diễn ra (Active)</button></li>
                                     <li><button onClick={() => updateFilter('status', 'PENDING')} className={currentStatus === 'PENDING' ? "text-gold font-bold" : "hover:text-gold transition-colors"}>Sắp bắt đầu (Pending)</button></li>
                                     <li><button onClick={() => updateFilter('status', 'CLOSED')} className={currentStatus === 'CLOSED' ? "text-gold font-bold" : "hover:text-gold transition-colors"}>Đã kết thúc (Closed)</button></li>
                                 </ul>
                             </div>
                             <div>
                                 <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6">Danh Mục</h3>
                                 <ul className="space-y-4 text-xs tracking-widest uppercase text-charcoal">
                                     <li><button onClick={() => updateFilter('category_id', '')} className={currentCategory === '' ? "text-gold font-bold" : "hover:text-gold transition-colors"}>Tất cả cổ vật</button></li>
                                     {categories.map(c => (
                                         <li key={c.id}>
                                            <button onClick={() => updateFilter('category_id', c.id)} className={currentCategory === c.id ? "text-gold font-bold" : "hover:text-gold transition-colors"}>{c.name}</button>
                                         </li>
                                     ))}
                                 </ul>
                             </div>
                         </div>
                     </div>

                     {/* Lưới sản phẩm */}
                     <div className="w-full md:w-3/4">
                         <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                            {auctions.map(auc => (
                                <AuctionCard key={auc.id} auc={auc} />
                            ))}
                            {auctions.length === 0 && (
                                 <div className="col-span-2 text-center py-24 text-muted border border-borderline border-dashed">
                                    <p className="font-serif text-xl text-charcoal mb-2">Chưa có hiện vật nào được trưng bày</p>
                                    <p className="text-xs">Bạn hãy thử thay đổi bộ lọc hoặc quay lại sau.</p>
                                 </div>
                            )}
                         </div>
                     </div>
                 </div>
            </div>
        </div>
    )
}
