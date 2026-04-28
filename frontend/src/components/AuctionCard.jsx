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
        <Link to={`/auctions/${auc.id}`} className="group flex flex-col border border-borderline hover:border-charcoal/30 transition-colors p-4 bg-white h-full">
            <div className="aspect-[4/3] bg-[#f0eae1] mb-6 overflow-hidden relative">
                {auc.cover_image && (
                    <img 
                        src={auc.cover_image} 
                        className="object-cover w-full h-full mix-blend-multiply group-hover:scale-105 transition-transform duration-700" 
                        alt={auc.product_name}
                    />
                )}
                
                {/* Status Badge */}
                <div className="absolute top-3 left-3 bg-white border border-borderline text-charcoal text-[9px] uppercase font-bold tracking-widest px-3 py-1 shadow-sm z-10">
                    {auc.status}
                </div>

                {/* Countdown Overlay for Pending/Active - Always visible but more prominent on hover */}
                {(auc.status === 'PENDING' || auc.status === 'ACTIVE') && (
                    <div className="absolute bottom-0 left-0 right-0 bg-charcoal/80 backdrop-blur-sm text-parchment py-2 px-4 flex justify-between items-center z-10">
                        <span className="text-[10px] uppercase tracking-widest font-bold flex items-center gap-2">
                            <Clock className="w-3 h-3 text-gold" />
                            {auc.status === 'PENDING' ? 'Bắt đầu sau' : 'Kết thúc sau'}
                        </span>
                        <span className="text-xs font-mono font-bold text-gold">{timeLeft}</span>
                    </div>
                )}
            </div>

            <h3 className="font-serif text-charcoal text-xl line-clamp-2 min-h-14 group-hover:text-gold transition-colors">{auc.product_name}</h3>
            
            <div className="mt-auto border-t border-borderline pt-4 flex justify-between items-end">
                <div>
                    <p className="text-[9px] uppercase text-gold font-bold tracking-widest mb-1">
                        {auc.status === 'PENDING' ? 'Giá khởi điểm' : 'Giá đấu hiện tại'}
                    </p>
                    <p className="text-lg font-semibold text-mahogany">
                        {auc.current_price.toLocaleString('vi-VN')} đ
                    </p>
                </div>
                <span className="text-[10px] tracking-widest uppercase text-charcoal flex items-center gap-2 font-bold group-hover:text-gold transition-colors">
                    Vào Sàn <span>→</span>
                </span>
            </div>
        </Link>
    );
};

export default AuctionCard;
