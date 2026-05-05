import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import client from '../api/client';
import {
    Wallet as WalletIcon, Lock, MapPin, CheckCircle,
    AlertTriangle, Loader, Edit3, User, Phone
} from 'lucide-react';

export default function Checkout() {
    const { invoice_id } = useParams();
    const navigate = useNavigate();

    const [invoice, setInvoice] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [paying, setPaying] = useState(false);

    // Thông tin giao hàng (ban đầu lấy từ DB, có thể sửa)
    const [editingAddress, setEditingAddress] = useState(false);
    const [shippingName, setShippingName] = useState('');
    const [shippingPhone, setShippingPhone] = useState('');
    const [shippingAddress, setShippingAddress] = useState('');

    // Trạng thái popup
    const [showSuccessPopup, setShowSuccessPopup] = useState(false);
    const [showInsufficientPopup, setShowInsufficientPopup] = useState(false);
    const [showPinModal, setShowPinModal] = useState(false);
    const [pinCode, setPinCode] = useState('');

    useEffect(() => {
        setLoading(true);
        client.get(`/invoices/${invoice_id}`)
            .then(res => {
                setInvoice(res.data);
                // Pre-fill thông tin giao hàng từ dữ liệu người dùng trong DB
                setShippingName(res.data.buyer_name || '');
                setShippingPhone(res.data.buyer_phone || '');
                setShippingAddress(res.data.buyer_address || '');
                setLoading(false);
            })
            .catch(err => {
                setError(err.response?.data?.detail || 'Không thể tải biên bản. Vui lòng thử lại.');
                setLoading(false);
            });
    }, [invoice_id]);

    const handlePaymentClick = () => {
        if (!shippingAddress.trim()) {
            alert('Vui lòng nhập địa chỉ giao hàng.');
            return;
        }
        setShowPinModal(true);
    };

    const submitPayment = async () => {
        if (pinCode.length !== 6) {
            alert('Vui lòng nhập đủ 6 chữ số PIN.');
            return;
        }
        setPaying(true);
        try {
            const fullAddress = `${shippingName} — ${shippingPhone}\n${shippingAddress}`;
            await client.post(`/invoices/${invoice_id}/checkout`, {
                dia_chi_giao_hang: fullAddress,
                ghi_chu: '',
                pin_code: pinCode
            });
            setShowPinModal(false);
            setShowSuccessPopup(true);
        } catch (e) {
            const detail = e.response?.data?.detail || '';
            const status = e.response?.status;
            // Chỉ hiện popup 'không đủ tiền' khi lỗi RÕ RÀNG là insufficient balance
            const isInsufficientError = 
                detail.toLowerCase().includes('không đủ tiền') ||
                detail.toLowerCase().includes('insufficient') ||
                detail.toLowerCase().includes('đủ tiền') ||
                detail.toLowerCase().includes('số dư');
            
            if (isInsufficientError) {
                setShowInsufficientPopup(true);
            } else {
                // Hiện lỗi thực tế để debug
                alert(`Lỗi ${status || ''}: ${detail || 'Lỗi hệ thống khi thanh toán. Vui lòng thử lại.'}`);
            }
        } finally {
            setPaying(false);
        }
    };

    if (loading) return (
        <div className="min-h-screen flex items-center justify-center">
            <div className="text-center">
                <Loader className="w-10 h-10 text-gold animate-spin mx-auto mb-4" />
                <p className="text-muted text-sm tracking-widest uppercase">Đang truy xuất biên bản...</p>
            </div>
        </div>
    );

    if (error) return (
        <div className="min-h-screen flex items-center justify-center">
            <div className="text-center max-w-md">
                <AlertTriangle className="w-12 h-12 text-mahogany mx-auto mb-4" />
                <h2 className="font-serif text-2xl mb-3">Không thể tải biên bản</h2>
                <p className="text-muted text-sm mb-6">{error}</p>
                <button onClick={() => navigate('/profile')} className="bg-mahogany text-white px-8 py-3 text-xs font-bold uppercase tracking-widest">
                    Quay về Hồ sơ
                </button>
            </div>
        </div>
    );

    // Kiểm tra trạng thái biên bản trước khi hiện form
    if (invoice && invoice.status !== 'PENDING') {
        const statusMessages = {
            'SUCCESS': { icon: <CheckCircle className="w-12 h-12 text-green-600 mx-auto mb-4" />, title: 'Biên bản đã thanh toán', msg: 'Biên bản này đã được thanh toán thành công. Xem đơn hàng của bạn trong hồ sơ.' },
            'FAILED': { icon: <AlertTriangle className="w-12 h-12 text-mahogany mx-auto mb-4" />, title: 'Biên bản đã hết hạn', msg: 'Biên bản này đã quá hạn thanh toán hoặc bị hủy bỏ. Nếu có thắc mắc vui lòng liên hệ hỗ trợ.' },
        };
        const info = statusMessages[invoice.status] || { icon: <AlertTriangle className="w-12 h-12 text-muted mx-auto mb-4" />, title: `Trạng thái: ${invoice.status}`, msg: 'Biên bản không còn hiệu lực để thanh toán.' };
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-center max-w-md">
                    {info.icon}
                    <h2 className="font-serif text-2xl mb-3">{info.title}</h2>
                    <p className="text-muted text-sm mb-6">{info.msg}</p>
                    <button onClick={() => navigate('/profile')} className="bg-mahogany text-white px-8 py-3 text-xs font-bold uppercase tracking-widest">
                        Xem Hồ Sơ Của Tôi
                    </button>
                </div>
            </div>
        );
    }

    const depositPaid = invoice.deposit_already_paid || 0;
    const winningPrice = invoice.winning_price || 0;
    const platformFeePct = invoice.platform_fee_pct || 0;
    const platformFeeAmount = invoice.platform_fee_amount || 0;
    // Tổng = giá thắng (đã bao gồm phí trong đó, hoặc chỉ là giá thắng)
    const totalToPay = winningPrice - depositPaid;
    const walletBalance = invoice.wallet_balance || 0;
    const isEnough = walletBalance >= totalToPay;

    return (
        <div className="max-w-7xl mx-auto px-6 py-12 animate-fade-in">
            {/* Popup Thành Công */}
            {showSuccessPopup && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center">
                    <div className="bg-white max-w-md w-full mx-4 p-10 text-center shadow-2xl animate-fade-in">
                        <div className="w-16 h-16 rounded-full bg-green-50 flex items-center justify-center mx-auto mb-6">
                            <CheckCircle className="w-8 h-8 text-green-600" />
                        </div>
                        <h2 className="font-serif text-3xl mb-3 text-charcoal">Thanh toán thành công!</h2>
                        <p className="text-muted text-sm leading-relaxed mb-2">
                            Số tiền <strong className="text-mahogany">{totalToPay.toLocaleString('vi-VN')} đ</strong> đã được chuyển vào Ví Escrow bảo mật.
                        </p>
                        <p className="text-xs text-muted mb-8 italic">Giao dịch của bạn được bảo vệ bởi The Curator Secure Protocol.</p>
                        <button
                            onClick={() => navigate('/profile')}
                            className="bg-mahogany text-white w-full py-4 text-xs font-bold uppercase tracking-widest hover:bg-mahogany-dark transition-colors"
                        >
                            Xem Đơn Hàng Của Tôi
                        </button>
                    </div>
                </div>
            )}

            {/* Popup Không Đủ Tiền */}
            {showInsufficientPopup && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center">
                    <div className="bg-white max-w-md w-full mx-4 p-10 text-center shadow-2xl animate-fade-in">
                        <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-6">
                            <AlertTriangle className="w-8 h-8 text-red-600" />
                        </div>
                        <h2 className="font-serif text-3xl mb-3 text-charcoal">Số dư không đủ</h2>
                        <p className="text-muted text-sm leading-relaxed mb-2">
                            Ví của bạn hiện có <strong className="text-charcoal">{walletBalance.toLocaleString('vi-VN')} đ</strong>, 
                            cần <strong className="text-mahogany">{totalToPay.toLocaleString('vi-VN')} đ</strong>.
                        </p>
                        <p className="text-xs text-muted mb-8">Vui lòng nạp thêm tiền vào ví để tiến hành thanh toán.</p>
                        <div className="flex gap-3">
                            <button
                                onClick={() => setShowInsufficientPopup(false)}
                                className="flex-1 border border-borderline text-charcoal py-3 text-xs font-bold uppercase tracking-widest hover:bg-parchment/50 transition-colors"
                            >
                                Để sau
                            </button>
                            <button
                                onClick={() => navigate('/profile')}
                                className="flex-1 bg-gold text-white py-3 text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-colors"
                            >
                                Nạp tiền ngay
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Header */}
            <div className="mb-12 border-b border-borderline pb-8">
                <p className="text-[10px] uppercase tracking-widest text-gold font-bold mb-2">Biên bản #{invoice_id?.substring(0, 8).toUpperCase()}</p>
                <h1 className="text-4xl md:text-5xl font-serif mb-2 text-charcoal">Xác nhận Thanh Toán</h1>
                <p className="text-muted text-sm font-serif italic">{invoice.product_name}</p>
            </div>

            <div className="flex flex-col lg:flex-row gap-16">
                {/* Cột Trái */}
                <div className="w-full lg:w-3/5 space-y-12">

                    {/* Thông tin giao hàng */}
                    <section>
                        <div className="flex justify-between items-end mb-6 border-b border-borderline pb-4">
                            <h3 className="font-serif text-2xl text-charcoal">Thông tin giao hàng</h3>
                            <button
                                onClick={() => setEditingAddress(!editingAddress)}
                                className="flex items-center gap-1 text-[10px] uppercase tracking-widest text-gold font-bold hover:text-mahogany transition-colors"
                            >
                                <Edit3 className="w-3 h-3" /> {editingAddress ? 'Lưu' : 'Thay đổi'}
                            </button>
                        </div>

                        {!editingAddress ? (
                            <div className="bg-[#F9F8F6] border border-borderline/50 p-6 space-y-3">
                                <div className="flex items-center gap-3 text-sm text-charcoal font-semibold">
                                    <User className="w-4 h-4 text-muted" />
                                    <span>{shippingName || <span className="text-muted italic">Chưa có tên</span>}</span>
                                </div>
                                <div className="flex items-center gap-3 text-sm text-charcoal">
                                    <Phone className="w-4 h-4 text-muted" />
                                    <span>{shippingPhone || <span className="text-muted italic">Chưa có SĐT</span>}</span>
                                </div>
                                <div className="flex items-start gap-3 text-sm text-charcoal">
                                    <MapPin className="w-4 h-4 text-muted shrink-0 mt-0.5" />
                                    <span className="leading-relaxed">{shippingAddress || <span className="text-red-500 italic">Chưa có địa chỉ — vui lòng bấm "Thay đổi"</span>}</span>
                                </div>
                            </div>
                        ) : (
                            <div className="bg-[#F9F8F6] border border-gold/50 p-6 space-y-4">
                                <div>
                                    <label className="text-[9px] uppercase tracking-widest text-muted font-bold block mb-2">Họ và Tên</label>
                                    <input value={shippingName} onChange={e => setShippingName(e.target.value)}
                                        className="w-full bg-white border border-borderline px-4 py-2 text-sm text-charcoal outline-none focus:border-gold transition-colors"
                                        placeholder="Nguyễn Văn A"
                                    />
                                </div>
                                <div>
                                    <label className="text-[9px] uppercase tracking-widest text-muted font-bold block mb-2">Số điện thoại</label>
                                    <input value={shippingPhone} onChange={e => setShippingPhone(e.target.value)}
                                        className="w-full bg-white border border-borderline px-4 py-2 text-sm text-charcoal outline-none focus:border-gold transition-colors"
                                        placeholder="+84 90 000 0000"
                                    />
                                </div>
                                <div>
                                    <label className="text-[9px] uppercase tracking-widest text-muted font-bold block mb-2">Địa chỉ nhận hàng</label>
                                    <textarea value={shippingAddress} onChange={e => setShippingAddress(e.target.value)}
                                        rows={3}
                                        className="w-full bg-white border border-borderline px-4 py-2 text-sm text-charcoal outline-none focus:border-gold transition-colors resize-none"
                                        placeholder="Số nhà, Đường, Phường/Xã, Quận/Huyện, Tỉnh/Thành phố"
                                    />
                                </div>
                            </div>
                        )}
                    </section>

                    {/* Phương thức thanh toán */}
                    <section>
                        <h3 className="font-serif text-2xl text-charcoal mb-6 border-b border-borderline pb-4">Phương thức thanh toán</h3>
                        <div className="border border-gold bg-white p-6 flex gap-4 items-center relative overflow-hidden">
                            <div className="absolute left-0 top-0 bottom-0 w-1 bg-gold" />
                            <div className="bg-[#EFEBE4] p-3 rounded-sm">
                                <WalletIcon className="w-6 h-6 text-charcoal" />
                            </div>
                            <div className="flex-1">
                                <h4 className="font-bold text-sm text-charcoal mb-1">Thanh toán bằng Ví Đấu Giá</h4>
                                <p className="text-xs text-muted">
                                    Số dư hiện tại: <span className={`font-bold ${isEnough ? 'text-green-700' : 'text-red-600'}`}>
                                        {walletBalance.toLocaleString('vi-VN')} đ
                                    </span>
                                    {!isEnough && <span className="text-red-500 ml-2">(Không đủ)</span>}
                                </p>
                            </div>
                            <div className="w-5 h-5 rounded-full border-4 border-gold bg-white shrink-0" />
                        </div>

                        <p className="text-[10px] uppercase tracking-widest text-muted mt-6 flex items-center gap-2">
                            <Lock className="w-3 h-3" /> Thanh toán bảo mật bởi Curator Secure Escrow Protocol
                        </p>
                    </section>
                </div>

                {/* Cột Phải — Hóa Đơn */}
                <div className="w-full lg:w-2/5">
                    <div className="bg-[#EFEBE4] p-8 sticky top-28">
                        <h3 className="font-serif text-2xl text-charcoal border-b border-borderline pb-4 mb-8">Tóm tắt đơn</h3>

                        {/* Hình ảnh + Tên sản phẩm */}
                        <div className="flex gap-5 mb-8 border-b border-borderline pb-8">
                            <div className="w-24 h-32 bg-charcoal/10 shrink-0 overflow-hidden">
                                {invoice.cover_image ? (
                                    <img src={invoice.cover_image} alt={invoice.product_name}
                                        className="w-full h-full object-cover mix-blend-multiply"
                                    />
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                        <span className="text-[9px] text-muted uppercase tracking-widest text-center px-2">Chưa có hình</span>
                                    </div>
                                )}
                            </div>
                            <div className="flex-1 min-w-0">
                                <p className="text-[9px] uppercase tracking-widest text-gold font-bold mb-2">Vật phẩm đấu giá</p>
                                <h4 className="font-serif text-lg leading-tight mb-2 text-charcoal line-clamp-3">{invoice.product_name}</h4>
                                {invoice.product_description && (
                                    <p className="text-xs italic text-muted line-clamp-2">{invoice.product_description}</p>
                                )}
                            </div>
                        </div>

                        {/* Bảng giá thực từ DB */}
                        <div className="space-y-4 mb-8 text-sm border-b border-borderline pb-8">
                            <div className="flex justify-between">
                                <span className="text-muted">Giá thắng đấu giá</span>
                                <span className="font-semibold text-charcoal">{winningPrice.toLocaleString('vi-VN')} đ</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted">Tiền cọc đã nộp</span>
                                <span className="font-semibold text-green-700">- {depositPaid.toLocaleString('vi-VN')} đ</span>
                            </div>
                            {platformFeePct > 0 && (
                                <div className="flex justify-between">
                                    <span className="text-muted">Phí nền tảng ({platformFeePct}%)</span>
                                    <span className="font-semibold text-charcoal">{platformFeeAmount.toLocaleString('vi-VN')} đ</span>
                                </div>
                            )}
                        </div>

                        {/* Tổng cần thanh toán thêm */}
                        <div className="mb-8 bg-white/60 p-4 rounded-sm">
                            <div className="flex justify-between items-end mb-1">
                                <span className="text-[10px] uppercase tracking-widest font-bold text-charcoal">Cần thanh toán thêm</span>
                            </div>
                            <p className="text-3xl font-serif text-mahogany">{totalToPay.toLocaleString('vi-VN')} đ</p>
                            <p className="text-[9px] text-muted mt-1 italic">Phí nền tảng sẽ do người bán chịu sau khi giao dịch hoàn tất</p>
                        </div>

                        <button
                            onClick={handlePaymentClick}
                            disabled={paying}
                            className={`w-full flex items-center justify-center gap-2 text-white py-4 text-xs font-bold uppercase tracking-widest transition-colors mb-4 ${
                                paying ? 'bg-muted cursor-wait' : 'bg-mahogany hover:bg-mahogany-dark'
                            }`}
                        >
                            {paying
                                ? <><Loader className="w-4 h-4 animate-spin" /> Đang xử lý...</>
                                : <><Lock className="w-4 h-4" /> Xác nhận &amp; Thanh toán Escrow</>
                            }
                        </button>

                        <p className="text-[9px] uppercase tracking-widest text-center text-muted leading-relaxed px-2">
                            Tiền được bảo vệ trong Escrow cho đến khi bạn xác nhận nhận hàng.
                        </p>
                    </div>
                </div>
            </div>

            {/* Modal Nhập PIN */}
            {showPinModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-sm w-full p-8 shadow-2xl border border-borderline">
                        <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4 border border-gray-200">
                            <Lock className="w-8 h-8 text-charcoal" />
                        </div>
                        <h3 className="text-2xl font-serif text-charcoal mb-2 italic text-center">Xác thực giao dịch</h3>
                        <p className="text-sm text-muted mb-6 text-center">Vui lòng nhập mã PIN bảo mật 6 số của bạn để tiến hành trừ tiền từ ví.</p>
                        
                        <div className="mb-6">
                            <input 
                                type="password" 
                                placeholder="••••••" 
                                className="input-luxury w-full bg-[#F9F8F6] text-center tracking-[0.5em] text-2xl font-bold"
                                value={pinCode}
                                onChange={(e) => setPinCode(e.target.value)}
                                maxLength={6}
                                autoFocus
                            />
                        </div>

                        <div className="flex gap-4">
                            <button 
                                onClick={() => {
                                    setShowPinModal(false);
                                    setPinCode('');
                                }} 
                                disabled={paying}
                                className="flex-1 border border-borderline py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gray-50"
                            >
                                Hủy
                            </button>
                            <button 
                                onClick={submitPayment} 
                                disabled={paying || pinCode.length !== 6} 
                                className="flex-1 bg-mahogany text-white py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-mahogany-dark transition-colors disabled:opacity-50"
                            >
                                {paying ? <Loader className="w-4 h-4 animate-spin mx-auto" /> : 'Xác nhận'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
