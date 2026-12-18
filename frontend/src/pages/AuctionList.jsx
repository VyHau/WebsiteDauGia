import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import client from '../api/client';
import AuctionCard from '../components/AuctionCard';

export default function AuctionList() {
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
        <div className="animate-fade-in pb-20">
            {/* Top Catalog Header Banner */}
            <div className="bg-gradient-to-r from-mahogany-deep via-mahogany to-mahogany-deep text-parchment py-14 px-6 border-b border-gold/30 mb-12">
                <div className="max-w-7xl mx-auto text-center">
                    <span className="text-[10px] tracking-[0.25em] uppercase text-gold font-bold block mb-2">The Curator Catalogue</span>
                    <h1 className="text-3xl md:text-5xl font-serif text-white font-bold mb-4">Các Hiện Vật Niêm Yết</h1>
                    <p className="text-xs sm:text-sm text-[#D6CECA] max-w-2xl mx-auto font-light leading-relaxed">
                        Tuyển tập những tác phẩm gốm sứ độc bản, đồ gỗ cung đình và di vật quý phái được tinh tuyển và giám định bởi hội đồng chuyên gia quốc tế.
                    </p>
                </div>
            </div>

            <div className="max-w-7xl mx-auto px-6">
                <div className="flex flex-col lg:flex-row gap-12">
                    {/* Sidebar Lọc */}
                    <div className="w-full lg:w-1/4">
                        <div className="sticky top-28 bg-white border border-borderline p-6 rounded-sm shadow-luxury space-y-8">
                            <div>
                                <h3 className="font-serif text-lg font-bold border-b border-borderline pb-3 mb-4 text-charcoal flex items-center justify-between">
                                    <span>Trạng Thái Phiên</span>
                                    <span className="text-[10px] text-muted font-sans font-normal uppercase">Lọc</span>
                                </h3>
                                <ul className="space-y-2 text-xs tracking-wider uppercase">
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('status', '')} 
                                            className={`w-full text-left px-3 py-2 rounded-sm transition-all flex items-center justify-between ${currentStatus === '' ? "bg-mahogany text-white font-bold" : "text-charcoal hover:bg-parchment"}`}
                                        >
                                            <span>Tất cả</span>
                                        </button>
                                    </li>
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('status', 'ACTIVE')} 
                                            className={`w-full text-left px-3 py-2 rounded-sm transition-all flex items-center justify-between ${currentStatus === 'ACTIVE' ? "bg-emerald-700 text-white font-bold" : "text-emerald-800 hover:bg-emerald-50"}`}
                                        >
                                            <span className="flex items-center gap-1.5">
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                                Đang diễn ra (Active)
                                            </span>
                                        </button>
                                    </li>
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('status', 'PENDING')} 
                                            className={`w-full text-left px-3 py-2 rounded-sm transition-all flex items-center justify-between ${currentStatus === 'PENDING' ? "bg-amber-700 text-white font-bold" : "text-amber-800 hover:bg-amber-50"}`}
                                        >
                                            <span>Sắp bắt đầu (Pending)</span>
                                        </button>
                                    </li>
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('status', 'CLOSED')} 
                                            className={`w-full text-left px-3 py-2 rounded-sm transition-all flex items-center justify-between ${currentStatus === 'CLOSED' ? "bg-stone-700 text-white font-bold" : "text-stone-700 hover:bg-stone-100"}`}
                                        >
                                            <span>Đã kết thúc (Closed)</span>
                                        </button>
                                    </li>
                                </ul>
                            </div>

                            <div>
                                <h3 className="font-serif text-lg font-bold border-b border-borderline pb-3 mb-4 text-charcoal">
                                    Danh Mục Cổ Vật
                                </h3>
                                <ul className="space-y-1.5 text-xs tracking-wider uppercase">
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('category_id', '')} 
                                            className={`w-full text-left px-3 py-2 rounded-sm transition-all ${currentCategory === '' ? "bg-parchment-dark text-gold-dark font-bold border-l-2 border-gold" : "text-charcoal hover:bg-parchment"}`}
                                        >
                                            Tất cả cổ vật
                                        </button>
                                    </li>
                                    {categories.map(c => (
                                        <li key={c.id}>
                                            <button 
                                                onClick={() => updateFilter('category_id', c.id)} 
                                                className={`w-full text-left px-3 py-2 rounded-sm transition-all ${currentCategory === c.id ? "bg-parchment-dark text-gold-dark font-bold border-l-2 border-gold" : "text-charcoal hover:bg-parchment"}`}
                                            >
                                                {c.name}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    </div>

                    {/* Lưới sản phẩm */}
                    <div className="w-full lg:w-3/4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                            {auctions.map(auc => (
                                <AuctionCard key={auc.id} auc={auc} />
                            ))}
                        </div>

                        {auctions.length === 0 && (
                            <div className="text-center py-24 px-6 bg-white border border-dashed border-borderline rounded-sm">
                                <p className="font-serif text-xl text-charcoal mb-2 font-bold">Chưa có hiện vật nào phù hợp</p>
                                <p className="text-xs text-muted mb-6">Bạn hãy thử thay đổi tiêu chí bộ lọc trạng thái hoặc danh mục.</p>
                                <button 
                                    onClick={() => { updateFilter('status', ''); updateFilter('category_id', ''); }} 
                                    className="btn-luxury-dark text-xs"
                                >
                                    Khôi phục bộ lọc
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
