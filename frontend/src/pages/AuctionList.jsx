import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import useAuctionCatalog from '../hooks/useAuctionCatalog';
import AuctionCard from '../components/AuctionCard';

export default function AuctionList() {
    const { auctions, categories, currentStatus, currentCategory, updateFilter, resetFilters } = useAuctionCatalog();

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
                <div className="flex flex-col lg:flex-row gap-8 lg:gap-10">
                    {/* Sidebar Lọc */}
                    <aside aria-label="Bộ lọc phiên đấu giá" className="w-full lg:w-1/4">
                        <div className="lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto bg-white border border-borderline p-5 xl:p-6 rounded-2xl shadow-luxury space-y-6 lg:space-y-8">
                            <div>
                                <h3 className="font-serif text-lg font-bold border-b border-borderline pb-3 mb-4 text-charcoal flex items-center justify-between">
                                    <span>Trạng Thái Phiên</span>
                                    <SlidersHorizontal className="w-4 h-4 text-gold-dark" aria-hidden="true" />
                                </h3>
                                <ul className="space-y-2 text-xs tracking-wide">
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('status', '')} 
                                            className={`w-full text-left px-3 py-2.5 lg:py-3 rounded-lg transition-colors flex items-center justify-between ${currentStatus === '' ? "bg-mahogany text-white font-bold" : "text-charcoal hover:bg-parchment"}`}
                                        >
                                            <span>Tất cả</span>
                                        </button>
                                    </li>
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('status', 'ACTIVE')} 
                                            className={`w-full text-left px-3 py-2.5 lg:py-3 rounded-lg transition-colors flex items-center justify-between ${currentStatus === 'ACTIVE' ? "bg-emerald-700 text-white font-bold" : "text-emerald-800 hover:bg-emerald-50"}`}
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
                                            className={`w-full text-left px-3 py-2.5 lg:py-3 rounded-lg transition-colors flex items-center justify-between ${currentStatus === 'PENDING' ? "bg-amber-700 text-white font-bold" : "text-amber-800 hover:bg-amber-50"}`}
                                        >
                                            <span>Sắp bắt đầu (Pending)</span>
                                        </button>
                                    </li>
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('status', 'CLOSED')} 
                                            className={`w-full text-left px-3 py-2.5 lg:py-3 rounded-lg transition-colors flex items-center justify-between ${currentStatus === 'CLOSED' ? "bg-stone-700 text-white font-bold" : "text-stone-700 hover:bg-stone-100"}`}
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
                                <ul className="space-y-2 text-xs tracking-wide">
                                    <li>
                                        <button 
                                            onClick={() => updateFilter('category_id', '')} 
                                            className={`w-full text-left px-3 py-2.5 lg:py-3 rounded-lg transition-colors ${currentCategory === '' ? "bg-parchment-dark text-mahogany font-semibold ring-1 ring-inset ring-gold/40" : "text-charcoal hover:bg-parchment"}`}
                                        >
                                            Tất cả cổ vật
                                        </button>
                                    </li>
                                    {categories.map(c => (
                                        <li key={c.id}>
                                            <button 
                                                onClick={() => updateFilter('category_id', c.id)} 
                                                className={`w-full text-left px-3 py-2.5 lg:py-3 rounded-lg transition-colors ${currentCategory === c.id ? "bg-parchment-dark text-mahogany font-semibold ring-1 ring-inset ring-gold/40" : "text-charcoal hover:bg-parchment"}`}
                                            >
                                                {c.name}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                            <div className="border-t border-borderline pt-5">
                                <button
                                    type="button"
                                    onClick={resetFilters}
                                    disabled={!currentStatus && !currentCategory}
                                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-mahogany/25 py-3 text-xs font-semibold text-mahogany transition-colors enabled:hover:bg-parchment disabled:opacity-50"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                    Đặt lại bộ lọc
                                </button>
                            </div>
                        </div>
                    </aside>

                    {/* Lưới sản phẩm */}
                    <div className="w-full lg:w-3/4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                            {auctions.map(auc => (
                                <AuctionCard key={auc.id} auc={auc} />
                            ))}
                        </div>

                        {auctions.length === 0 && (
                            <div className="text-center py-24 px-6 bg-white border border-dashed border-borderline rounded-2xl">
                                <p className="font-serif text-xl text-charcoal mb-2 font-bold">Chưa có hiện vật nào phù hợp</p>
                                <p className="text-xs text-muted mb-6">Bạn hãy thử thay đổi tiêu chí bộ lọc trạng thái hoặc danh mục.</p>
                                <button 
                                    onClick={resetFilters}
                                    className="btn-luxury-dark rounded-lg text-xs"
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
