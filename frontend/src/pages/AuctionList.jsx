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
        <div className="max-w-7xl mx-auto px-6 py-12">
            <div className="text-center mb-16 px-4">
                <h2 className="text-xs tracking-widest uppercase text-muted mb-4">Danh mục Đấu giá</h2>
                <h1 className="text-4xl md:text-5xl font-serif mb-6 text-charcoal">Các hiện vật Niêm yết</h1>
                <p className="text-muted text-sm max-w-2xl mx-auto">Tuyển tập những tác phẩm, đồ gốm sứ & di vật quý phái được tinh tuyển bởi các chuyên gia thẩm định hàng đầu Châu Á.</p>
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
                            <div className="col-span-2 text-center py-20 text-muted border border-borderline border-dashed">
                                Không có dữ liệu để hiển thị.
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}
