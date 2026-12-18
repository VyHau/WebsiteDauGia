import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';

const AuctionCard = ({ auc }) => {
    const [timeLeft, setTimeLeft] = useState('');

    useEffect(() => {
        const calculateTimeLeft = () => {
            const targetDate = auc.status === 'PENDING' ? new Date(auc.start_time) : new Date(auc.end_time);
            const difference = targetDate - new Date();

            if (difference <= 0) {
                return '00:00:00';
            }

            const days = Math.floor(difference / (1000 * 60 * 60 * 24));
            const hours = Math.floor((difference / (1000 * 60 * 60)) % 24);
            const minutes = Math.floor((difference / 1000 / 60) % 60);
            const seconds = Math.floor((difference / 1000) % 60);

            let res = '';
            if (days > 0) res += `${days}d `;
            res += `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
            return res;
        };

        if (auc.status === 'PENDING' || auc.status === 'ACTIVE') {
            setTimeLeft(calculateTimeLeft());
            const timer = setInterval(() => {
                setTimeLeft(calculateTimeLeft());
            }, 1000);
            return () => clearInterval(timer);
        }
    }, [auc.start_time, auc.end_time, auc.status]);

    return (
        <Link to={`/auctions/${auc.id}`} className="group flex flex-col bg-white border border-borderline hover:border-gold/60 rounded-sm shadow-luxury hover:shadow-luxury-lg transition-all duration-300 h-full overflow-hidden">
            {/* Museum Exhibition Frame */}
            <div className="aspect-[4/3] bg-[#EFEAE2] overflow-hidden relative flex items-center justify-center p-3">
                {auc.cover_image ? (
                    <img 
                        src={auc.cover_image} 
                        className="object-contain w-full h-full mix-blend-multiply group-hover:scale-105 transition-transform duration-700" 
                        alt={auc.product_name}
                    />
                ) : (
                    <div className="w-full h-full flex items-center justify-center text-muted/50 text-xs italic font-serif">
                        Chưa có hình ảnh
                    </div>
                )}
                
                {/* Status Badge */}
                <div className="absolute top-3 left-3 z-10">
                    {auc.status === 'ACTIVE' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80 shadow-sm rounded-sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                            Đang đấu giá
                        </span>
                    ) : auc.status === 'PENDING' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 shadow-sm rounded-sm">
                            <Clock className="w-3 h-3 text-amber-600" />
                            Sắp bắt đầu
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-stone-100 text-stone-600 border border-stone-200 shadow-sm rounded-sm">
                            Đã kết thúc
                        </span>
                    )}
                </div>

                {/* Lot Number Badge */}
                <div className="absolute top-3 right-3 z-10 bg-black/60 backdrop-blur-sm text-parchment text-[9px] font-mono tracking-wider px-2 py-0.5 rounded-sm">
                    LOT #{auc.id.split('-')[0].toUpperCase()}
                </div>

                {/* Countdown Overlay for Pending/Active */}
                {(auc.status === 'PENDING' || auc.status === 'ACTIVE') && (
                    <div className="absolute bottom-0 left-0 right-0 bg-mahogany-deep/90 backdrop-blur-sm text-parchment py-1.5 px-3 flex justify-between items-center z-10 border-t border-gold/20">
                        <span className="text-xs font-medium flex items-center gap-1.5 text-parchment-light">
                            <Clock className="w-3 h-3 text-gold" />
                            {auc.status === 'PENDING' ? 'Bắt đầu sau' : 'Còn lại'}
                        </span>
                        <span className="text-xs font-mono font-bold text-gold tracking-wider">{timeLeft}</span>
                    </div>
                )}
            </div>

            {/* Card Content */}
            <div className="p-5 flex flex-col flex-1">
                {auc.origin && (
                    <p className="text-xs text-gold-dark font-medium mb-1.5 flex items-center gap-1">
                        <span>Di vật:</span> {auc.origin}
                    </p>
                )}
                <h3 className="font-serif text-charcoal text-lg font-bold line-clamp-2 min-h-[3.25rem] group-hover:text-gold-dark transition-colors leading-snug">
                    {auc.product_name}
                </h3>
                
                {/* Price & Action */}
                <div className="mt-auto pt-4 border-t border-borderline">
                    <div className="flex justify-between items-end mb-3">
                        <div>
                            <p className="text-xs text-muted font-medium mb-0.5">
                                {auc.status === 'PENDING' ? 'Giá khởi điểm' : 'Mức giá hiện tại'}
                            </p>
                            <p className="text-lg font-serif font-bold text-mahogany tracking-tight">
                                {auc.current_price.toLocaleString('vi-VN')} <span className="text-xs font-sans font-normal text-muted">đ</span>
                            </p>
                        </div>
                        {auc.step_price && (
                            <span className="text-[10px] font-mono text-muted bg-parchment px-2 py-1 border border-borderline rounded-sm">
                                +{auc.step_price.toLocaleString('vi-VN')}đ / bước
                            </span>
                        )}
                    </div>

                    <button 
                        type="button"
                        className="w-full py-2.5 px-4 text-center rounded-sm text-xs font-semibold tracking-wider transition-all duration-300 flex items-center justify-center gap-1.5 bg-mahogany text-white group-hover:bg-gold group-hover:text-mahogany-deep shadow-sm"
                    >
                        <span>{auc.status === 'ACTIVE' ? 'Vào ra giá ngay' : 'Xem chi tiết'}</span>
                        <span className="text-sm font-sans transition-transform group-hover:translate-x-1">→</span>
                    </button>
                </div>
            </div>
        </Link>
    );
};

export default AuctionCard;
