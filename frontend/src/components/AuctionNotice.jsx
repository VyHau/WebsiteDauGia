import { useLayoutEffect, useRef } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, ShieldCheck, X } from 'lucide-react';

const notices = {
    verification: {
        icon: ShieldCheck,
        title: 'Xác thực danh tính',
        message: 'Bạn cần xác thực CCCD để đăng bán. Thông tin và ảnh đã chọn sẽ được giữ lại khi bạn quay về.',
        action: 'Tiến hành xác thực',
    },
    error: {
        icon: AlertCircle,
        title: 'Chưa thể đăng phiên',
        action: 'Quay lại chỉnh sửa',
    },
    success: {
        icon: CheckCircle2,
        title: 'Đã gửi phiên đấu giá',
        message: 'Phiên của bạn đang chờ kiểm duyệt. Bạn có thể theo dõi kết quả trong mục Phiên đấu giá của tôi.',
        action: 'Xem phiên của tôi',
    },
};

export default function AuctionNotice({ notice, onClose, onVerify }) {
    const dialog = useRef(null);
    const primary = useRef(null);
    const { icon: Icon, title, message, action } = notices[notice.kind];
    const verifying = notice.kind === 'verification';

    useLayoutEffect(() => {
        const element = dialog.current;
        const overflow = document.body.style.overflow;
        element.showModal();
        primary.current.focus();
        document.body.style.overflow = 'hidden';
        return () => {
            element.close();
            document.body.style.overflow = overflow;
        };
    }, []);

    return (
        <dialog
            ref={dialog}
            aria-labelledby="auction-notice-title"
            aria-describedby="auction-notice-message"
            onCancel={onClose}
            onClick={event => { if (event.target === event.currentTarget) onClose(); }}
            className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-borderline-gold bg-parchment-light p-0 text-charcoal shadow-2xl backdrop:bg-mahogany-deep/60 backdrop:backdrop-blur-sm"
        >
            <div className="relative px-6 pb-7 pt-9 text-center sm:px-9 sm:pb-9">
                <button
                    type="button"
                    aria-label="Đóng"
                    onClick={onClose}
                    className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-full text-charcoal-muted transition hover:bg-parchment-dark focus-visible:outline-gold-dark"
                >
                    <X size={19} />
                </button>
                <div aria-hidden="true" className="mb-5 flex items-center justify-center gap-4">
                    <span className="h-px w-14 bg-gradient-to-r from-transparent to-gold" />
                    <span className="grid h-14 w-14 place-items-center rounded-full bg-mahogany text-gold-light ring-1 ring-gold ring-offset-[3px] ring-offset-parchment-light">
                        <Icon size={30} strokeWidth={1.6} />
                    </span>
                    <span className="h-px w-14 bg-gradient-to-l from-transparent to-gold" />
                </div>
                <h2 id="auction-notice-title" className="font-serif text-2xl font-bold text-mahogany-deep sm:text-[1.75rem]">
                    {title}
                </h2>
                <p id="auction-notice-message" className="mt-3 whitespace-pre-line break-words text-sm leading-6 text-charcoal-muted [text-wrap:balance]">
                    {notice.message || message}
                </p>
                <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row">
                    {verifying && (
                        <button type="button" onClick={onClose}
                            className="min-h-11 rounded-lg border border-borderline-gold px-6 text-sm font-semibold text-mahogany transition hover:bg-parchment-dark">
                            Để sau
                        </button>
                    )}
                    <button type="button" ref={primary} onClick={verifying ? onVerify : onClose}
                        className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-mahogany px-4 py-3 text-sm font-semibold text-white transition hover:bg-mahogany-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-dark">
                        {action}
                        {verifying && <ArrowRight size={17} className="text-gold-light" aria-hidden="true" />}
                    </button>
                </div>
            </div>
        </dialog>
    );
}
