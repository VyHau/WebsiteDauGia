import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import client from '../api/client';
import {
    Wallet as WalletIcon, Lock, MapPin, CheckCircle,
    AlertTriangle, Loader, Edit3, User, Phone, ShieldCheck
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
        const info = statusMessages[invoice.status === 'EXPIRED' ? 'FAILED' : invoice.status] || { icon: <AlertTriangle className="w-12 h-12 text-muted mx-auto mb-4" />, title: `Trạng thái: ${invoice.status}`, msg: 'Biên bản không còn hiệu lực để thanh toán.' };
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
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 animate-fade-in">
            {/* Popup Thành Công */}
            {showSuccessPopup && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 text-center shadow-2xl rounded-sm border border-borderline animate-fade-in">
                        <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-6 border-2 border-emerald-300">
                            <CheckCircle className="w-8 h-8 text-emerald-600" />
                        </div>
                        <span className="seal-stamp mb-3">ĐÃ KÝ QUỸ THÀNH CÔNG</span>
                        <h2 className="font-serif text-2xl font-bold mb-2 text-charcoal">Thanh toán hoàn tất!</h2>
                        <p className="text-muted text-xs leading-relaxed mb-3">
                            Số tiền <strong className="text-mahogany font-serif text-base">{totalToPay.toLocaleString('vi-VN')} đ</strong> đã được phong tỏa an toàn trong Hợp Đồng Ký Quỹ Escrow.
                        </p>
                        <p className="text-[10px] text-muted mb-8 italic">Vật phẩm sẽ được người bán đóng gói và vận chuyển bảo hiểm tới địa chỉ của bạn.</p>
                        <button
                            onClick={() => navigate('/profile')}
                            className="btn-luxury-gold w-full py-3.5 text-xs font-bold"
                        >
                            Xem Đơn Hàng Của Tôi
                        </button>
                    </div>
                </div>
            )}

            {/* Popup Không Đủ Tiền */}
            {showInsufficientPopup && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 text-center shadow-2xl rounded-sm border border-borderline animate-fade-in">
                        <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center mx-auto mb-6 border-2 border-amber-300">
                            <AlertTriangle className="w-8 h-8 text-amber-600" />
                        </div>
                        <h2 className="font-serif text-2xl font-bold mb-2 text-charcoal">Số dư ví không đủ</h2>
                        <p className="text-muted text-xs leading-relaxed mb-3">
                            Ví của bạn hiện có <strong className="text-charcoal font-mono">{walletBalance.toLocaleString('vi-VN')} đ</strong>, 
                            cần thanh toán <strong className="text-mahogany font-mono">{totalToPay.toLocaleString('vi-VN')} đ</strong>.
                        </p>
                        <p className="text-[10px] text-muted mb-8">Vui lòng nạp thêm tiền vào ví để kích hoạt thanh toán ký quỹ.</p>
                        <div className="flex gap-3">
                            <button
                                onClick={() => setShowInsufficientPopup(false)}
                                className="flex-1 border border-borderline text-charcoal py-3 text-xs font-bold uppercase tracking-widest hover:bg-parchment rounded-sm transition-colors"
                            >
                                Để sau
                            </button>
                            <button
                                onClick={() => navigate('/profile')}
                                className="flex-1 btn-luxury-gold py-3 text-xs font-bold"
                            >
                                Nạp tiền ngay
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Header */}
            <div className="mb-12 border-b border-borderline pb-8">
                <div className="flex items-center gap-2 mb-2">
                    <span className="text-[10px] uppercase tracking-[0.2em] text-gold-dark font-bold">Biên Bản Thắng Đấu Giá #{invoice_id?.substring(0, 8).toUpperCase()}</span>
                </div>
                <h1 className="text-3xl md:text-5xl font-serif mb-2 text-charcoal font-bold">Xác Nhận & Thanh Toán Ký Quỹ</h1>
                <p className="text-muted text-xs sm:text-sm font-serif italic text-gold-dark">{invoice.product_name}</p>
            </div>

            <div className="flex flex-col lg:flex-row gap-12">
                {/* Cột Trái */}
                <div className="w-full lg:w-3/5 space-y-10">

                    {/* Thông tin giao hàng */}
                    <section className="bg-white border border-borderline p-8 rounded-sm shadow-luxury">
                        <div className="flex justify-between items-center mb-6 border-b border-borderline pb-4">
                            <h3 className="font-serif text-xl font-bold text-charcoal">Thông Tin Giao Nhận Cổ Vật</h3>
                            <button
                                onClick={() => setEditingAddress(!editingAddress)}
                                className="flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-gold-dark font-bold hover:text-mahogany transition-colors"
                            >
                                <Edit3 className="w-3.5 h-3.5" /> {editingAddress ? 'Lưu địa chỉ' : 'Thay đổi'}
                            </button>
                        </div>

                        {!editingAddress ? (
                            <div className="bg-parchment border border-borderline p-6 rounded-sm space-y-3">
                                <div className="flex items-center gap-3 text-sm text-charcoal font-semibold">
                                    <User className="w-4 h-4 text-gold-dark" />
                                    <span>{shippingName || <span className="text-muted italic">Chưa có tên</span>}</span>
                                </div>
                                <div className="flex items-center gap-3 text-sm text-charcoal font-mono">
                                    <Phone className="w-4 h-4 text-gold-dark" />
                                    <span>{shippingPhone || <span className="text-muted italic">Chưa có SĐT</span>}</span>
                                </div>
                                <div className="flex items-start gap-3 text-sm text-charcoal">
                                    <MapPin className="w-4 h-4 text-gold-dark shrink-0 mt-0.5" />
                                    <span className="leading-relaxed">{shippingAddress || <span className="text-seal italic">Chưa có địa chỉ — vui lòng bấm "Thay đổi"</span>}</span>
                                </div>
                            </div>
                        ) : (
                            <div className="bg-parchment border border-gold/50 p-6 rounded-sm space-y-4">
                                <div>
                                    <label className="text-[10px] uppercase tracking-widest text-muted font-bold block mb-1.5">Họ và Tên Người Nhận</label>
                                    <input value={shippingName} onChange={e => setShippingName(e.target.value)}
                                        className="input-luxury w-full bg-white"
                                        placeholder="Nguyễn Văn A"
                                    />
                                </div>
                                <div>
                                    <label className="text-[10px] uppercase tracking-widest text-muted font-bold block mb-1.5">Số điện thoại liên lạc</label>
                                    <input value={shippingPhone} onChange={e => setShippingPhone(e.target.value)}
                                        className="input-luxury w-full bg-white font-mono"
                                        placeholder="+84 90 000 0000"
                                    />
                                </div>
                                <div>
                                    <label className="text-[10px] uppercase tracking-widest text-muted font-bold block mb-1.5">Địa chỉ giao nhận chi tiết</label>
                                    <textarea value={shippingAddress} onChange={e => setShippingAddress(e.target.value)}
                                        rows={3}
                                        className="input-luxury w-full bg-white resize-none"
                                        placeholder="Số nhà, Đường, Phường/Xã, Quận/Huyện, Tỉnh/Thành phố"
                                    />
                                </div>
                            </div>
                        )}
                    </section>

                    {/* Phương thức thanh toán */}
                    <section className="bg-white border border-borderline p-8 rounded-sm shadow-luxury">
                        <h3 className="font-serif text-xl font-bold text-charcoal mb-6 border-b border-borderline pb-4">Phương Thức Ký Quỹ</h3>
                        <div className="border-2 border-gold/60 bg-gradient-to-r from-[#FAF7F2] to-white p-6 rounded-sm flex gap-4 items-center relative overflow-hidden">
                            <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-gold" />
                            <div className="w-12 h-12 rounded-sm bg-mahogany flex items-center justify-center text-gold shrink-0 shadow-sm">
                                <WalletIcon className="w-6 h-6 text-gold" />
                            </div>
                            <div className="flex-1">
                                <h4 className="font-bold text-sm text-charcoal mb-0.5">Thanh toán qua Ví Ký Quỹ The Curator</h4>
                                <p className="text-xs text-muted">
                                    Số dư khả dụng: <span className={`font-bold font-mono ${isEnough ? 'text-emerald-700' : 'text-seal'}`}>
                                        {walletBalance.toLocaleString('vi-VN')} đ
                                    </span>
                                    {!isEnough && <span className="text-seal ml-2 font-bold">(Không đủ để thanh toán)</span>}
                                </p>
                            </div>
                            <div className="w-5 h-5 rounded-full border-4 border-gold bg-mahogany shrink-0" />
                        </div>

                        <div className="bg-parchment p-4 rounded-sm border border-borderline mt-6 flex items-center gap-3">
                            <ShieldCheck className="w-5 h-5 text-gold shrink-0" />
                            <p className="text-[11px] text-muted leading-relaxed font-light">
                                Toàn bộ khoản tiền sẽ được phong tỏa tại hợp đồng ký quỹ Escrow cho tới khi bạn nhận và kiểm tra hiện vật đúng với biên bản giám định.
                            </p>
                        </div>
                    </section>
                </div>

                {/* Cột Phải — Hóa Đơn Tóm Tắt */}
                <div className="w-full lg:w-2/5">
                    <div className="bg-white border-2 border-borderline p-8 rounded-sm shadow-luxury-lg sticky top-28">
                        <div className="flex justify-between items-center border-b border-borderline pb-4 mb-6">
                            <h3 className="font-serif text-2xl text-charcoal font-bold">Biên Lai Quyết Toán</h3>
                            <span className="seal-stamp text-[9px] py-0.5 px-2">ESCROW PROTOCOL</span>
                        </div>

                        {/* Hình ảnh + Tên sản phẩm */}
                        <div className="flex gap-4 mb-6 border-b border-borderline pb-6">
                            <div className="w-24 h-28 bg-[#EFEAE2] border border-borderline rounded-sm shrink-0 overflow-hidden flex items-center justify-center p-1">
                                {invoice.cover_image ? (
                                    <img src={invoice.cover_image} alt={invoice.product_name}
                                        className="w-full h-full object-contain mix-blend-multiply"
                                    />
                                ) : (
                                    <span className="text-[9px] text-muted uppercase tracking-widest text-center px-1 font-serif">Chưa có ảnh</span>
                                )}
                            </div>
                            <div className="flex-1 min-w-0">
                                <span className="text-[9px] uppercase tracking-widest text-gold-dark font-bold block mb-1">Hiện vật trúng đấu giá</span>
                                <h4 className="font-serif text-base font-bold leading-snug mb-1 text-charcoal line-clamp-2">{invoice.product_name}</h4>
                                {invoice.product_description && (
                                    <p className="text-xs text-muted line-clamp-2 font-light">{invoice.product_description}</p>
                                )}
                            </div>
                        </div>

                        {/* Bảng giá thực từ DB */}
                        <div className="space-y-3 mb-6 text-xs border-b border-borderline pb-6">
                            <div className="flex justify-between">
                                <span className="text-muted">Mức giá thắng cuộc</span>
                                <span className="font-serif font-bold text-charcoal text-sm">{winningPrice.toLocaleString('vi-VN')} đ</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted">Tiền cọc đã bảo lưu</span>
                                <span className="font-semibold text-emerald-700">- {depositPaid.toLocaleString('vi-VN')} đ</span>
                            </div>
                            {platformFeePct > 0 && (
                                <div className="flex justify-between">
                                    <span className="text-muted">Phí nền tảng ({platformFeePct}%)</span>
                                    <span className="font-semibold text-charcoal">{platformFeeAmount.toLocaleString('vi-VN')} đ</span>
                                </div>
                            )}
                        </div>

                        {/* Tổng cần thanh toán thêm */}
                        <div className="mb-6 bg-parchment p-4 rounded-sm border border-borderline">
                            <span className="text-[10px] uppercase tracking-widest font-bold text-muted block mb-1">Số tiền cần thanh toán thêm:</span>
                            <p className="text-3xl font-serif font-bold text-mahogany tracking-tight">{totalToPay.toLocaleString('vi-VN')} <span className="text-sm font-sans text-muted">đ</span></p>
                            <p className="text-[9px] text-muted mt-1 italic">Được hoàn 100% nếu sản phẩm có sai khác so với hồ sơ thẩm định</p>
                        </div>

                        <button
                            onClick={handlePaymentClick}
                            disabled={paying}
                            className={`w-full btn-luxury-gold py-4 text-xs font-bold uppercase tracking-widest shadow-md flex items-center justify-center gap-2 mb-4 ${
                                paying ? 'opacity-70 cursor-wait' : ''
                            }`}
                        >
                            {paying
                                ? <><Loader className="w-4 h-4 animate-spin" /> Đang ký quỹ Escrow...</>
                                : <><Lock className="w-4 h-4" /> Xác Nhận & Thanh Toán Ký Quỹ</>
                            }
                        </button>

                        <p className="text-[9.5px] uppercase tracking-widest text-center text-muted leading-relaxed">
                            Bảo mật 100% qua Curator Multi-Signature Escrow
                        </p>
                    </div>
                </div>
            </div>

            {/* Modal Nhập PIN */}
            {showPinModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-sm w-full p-8 shadow-2xl rounded-sm border border-borderline animate-fade-in">
                        <div className="w-16 h-16 bg-parchment rounded-full flex items-center justify-center mx-auto mb-4 border border-gold/40">
                            <Lock className="w-7 h-7 text-gold-dark" />
                        </div>
                        <h3 className="text-2xl font-serif text-charcoal mb-2 font-bold text-center">Xác Thực Giao Dịch</h3>
                        <p className="text-xs text-muted mb-6 text-center leading-relaxed">Vui lòng nhập mã PIN bảo mật 6 số của bạn để tiến hành trích xuất ngân lượng ký quỹ.</p>
                        
                        <div className="mb-6">
                            <input 
                                type="password" 
                                placeholder="••••••" 
                                className="input-luxury w-full bg-[#FAF7F2] text-center tracking-[0.5em] text-2xl font-bold font-mono"
                                value={pinCode}
                                onChange={(e) => setPinCode(e.target.value)}
                                maxLength={6}
                                autoFocus
                            />
                        </div>

                        <div className="flex gap-3">
                            <button 
                                onClick={() => {
                                    setShowPinModal(false);
                                    setPinCode('');
                                }} 
                                disabled={paying}
                                className="flex-1 border border-borderline py-3 text-xs uppercase tracking-widest font-bold hover:bg-gray-50 rounded-sm"
                            >
                                Hủy
                            </button>
                            <button 
                                onClick={submitPayment} 
                                disabled={paying || pinCode.length !== 6} 
                                className="flex-1 btn-luxury-dark py-3 text-xs font-bold disabled:opacity-50"
                            >
                                {paying ? <Loader className="w-4 h-4 animate-spin mx-auto" /> : 'Xác Nhận'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
