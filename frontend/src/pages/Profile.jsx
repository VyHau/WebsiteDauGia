import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import client from '../api/client';
import { LogOut, ShieldCheck, User as UserIcon, Award, Wallet as WalletIcon, Lock, Loader } from 'lucide-react';
import { RecaptchaVerifier, signInWithPhoneNumber } from 'firebase/auth';
import { auth } from '../lib/firebase';

const invoiceStatuses = { PENDING: 'Chờ thanh toán', EXPIRED: 'Hết hạn thanh toán', FAILED: 'Đã hết hạn', SUCCESS: 'Đã thanh toán' };

const orderStatuses = {
    PENDING_SHIP: 'Chờ gửi hàng',
    SHIPPING: 'Đang giao',
    RECEIVED: 'Đã nhận hàng',
    DISPUTED: 'Đang khiếu nại',
    COMPLETED: 'Đã giải ngân',
    REFUNDED: 'Đã hoàn tiền',
};

function DisputeResult({ order }) {
    if (!order.resolution_reason) return null;
    return (
        <div className="mt-1 max-w-xs break-words text-[11px] font-sans font-normal text-muted">
            <strong>{order.dispute_status === 'RESOLVED' ? 'Admin chấp nhận khiếu nại' : 'Admin từ chối khiếu nại'}</strong>
            <div className="whitespace-pre-wrap text-charcoal">{order.resolution_reason}</div>
        </div>
    );
}

export default function Profile() {
    const navigate = useNavigate();
    const location = useLocation();
    const [profile, setProfile] = useState(null);
    const [purchases, setPurchases] = useState([]);
    const [sales, setSales] = useState([]);
    const [walletTransactions, setWalletTransactions] = useState([]);
    const [showShippingModal, setShowShippingModal] = useState(null); // Lưu order_id đang cần cập nhật
    const [shippingInfo, setShippingInfo] = useState({ carrier_name: '', tracking_number: '', estimated_delivery: '' });
    const [showReviewModal, setShowReviewModal] = useState(null); 
    const [reviewInfo, setReviewInfo] = useState({ rating: 5, comment: '' });
    const [showDisputeModal, setShowDisputeModal] = useState(null);
    const [disputeInfo, setDisputeInfo] = useState({ reason: '', description: '' });
    const [disputeFiles, setDisputeFiles] = useState([]);
    const [confirmingOrder, setConfirmingOrder] = useState(null);
    const [disputeSubmitting, setDisputeSubmitting] = useState(false);
    const [showDepositModal, setShowDepositModal] = useState(false);
    const [depositAmount, setDepositAmount] = useState(50000);
    const [depositLoading, setDepositLoading] = useState(false);
    const [depositError, setDepositError] = useState('');
    const [showSuccessPopup, setShowSuccessPopup] = useState(false);
    
    // States for PIN Setup
    const [showPinModal, setShowPinModal] = useState(false);
    const [pinStep, setPinStep] = useState(1); // 1: Nhập SĐT, 2: Nhập OTP, 3: Đặt PIN
    const [phoneNumber, setPhoneNumber] = useState('');
    const [otp, setOtp] = useState('');
    const [newPin, setNewPin] = useState('');
    const [confirmationResult, setConfirmationResult] = useState(null);
    const [countdown, setCountdown] = useState(0);
    const [pinLoading, setPinLoading] = useState(false);

    useEffect(() => {
        const queryParams = new URLSearchParams(location.search);
        const sessionId = queryParams.get('session_id');
        if (!sessionId) return;
        let alive = true;
        let attempts = 0;
        const poll = async () => {
            try {
                const { data } = await client.get(`/payments/stripe/status/${encodeURIComponent(sessionId)}`);
                if (!alive) return;
                if (data.status === 'SUCCESS') { setShowSuccessPopup(true); loadProfile(); navigate('/profile', { replace: true }); return; }
                if (data.status === 'FAILED') { setDepositError('Thanh toán chưa hoàn tất. Bạn có thể thử lại.'); navigate('/profile', { replace: true }); return; }
            } catch { /* Webhook may not have arrived yet. */ }
            if (alive && ++attempts < 20) setTimeout(poll, 1500);
        };
        poll();
        return () => { alive = false; };
    }, [location, navigate]);

    const loadProfile = () => {
        client.get('/auth/me')
            .then(res => setProfile(res.data))
            .catch(() => {
                 navigate('/login');
            });
    };

    useEffect(() => {
        loadProfile();
            
        client.get('/orders/me/purchases')
            .then(res => setPurchases(res.data))
            .catch(console.error);

        client.get('/orders/me/sales')
            .then(res => setSales(res.data))
            .catch(console.error);
        client.get('/wallets/transactions').then(res => setWalletTransactions(res.data)).catch(console.error);
    }, [navigate]);

    const handleUpdateShipping = async () => {
        if(!shippingInfo.carrier_name || !shippingInfo.tracking_number || !shippingInfo.estimated_delivery) {
            alert("Vui lòng điền đầy đủ thông tin vận chuyển và ngày dự kiến");
            return;
        }
        try {
            await client.post(`/orders/${showShippingModal}/shipping`, shippingInfo);
            alert("Cập nhật vận đơn thành công!");
            setShowShippingModal(null);
            client.get('/orders/me/sales').then(res => setSales(res.data));
        } catch (error) {
            alert(error.response?.data?.detail || "Lỗi cập nhật vận đơn");
        }
    };

    const handleConfirmReceipt = async (orderId) => {
        if (confirmingOrder || !window.confirm("Bạn đã nhận đúng hàng và không có khiếu nại? Sau khi xác nhận, tiền sẽ chuyển ngay cho người bán và bạn sẽ không thể gửi khiếu nại cho đơn này.")) return;
        setConfirmingOrder(orderId);
        try {
            const res = await client.post(`/orders/${orderId}/confirm-receipt`);
            alert(res.data?.message || "Xác nhận đã nhận hàng và giải ngân thành công!");
            client.get('/orders/me/purchases').then(res => setPurchases(res.data));
            loadProfile();
        } catch (error) {
            alert(error.response?.data?.detail || "Lỗi xác nhận");
        } finally {
            setConfirmingOrder(null);
        }
    };

    const handleCreateDispute = async () => {
        if (disputeSubmitting) return;
        if (!disputeInfo.reason.trim() || !disputeInfo.description.trim()) {
            alert("Vui lòng nhập đầy đủ lý do và mô tả chi tiết khiếu nại.");
            return;
        }
        setDisputeSubmitting(true);
        try {
            const formData = new FormData();
            formData.append('reason', disputeInfo.reason.trim());
            formData.append('description', disputeInfo.description.trim());
            disputeFiles.forEach(file => formData.append('evidence_images', file));
            const res = await client.post(`/orders/${showDisputeModal}/dispute`, formData);
            alert(res.data?.message || "Gửi khiếu nại thành công! Admin sẽ xem xét và xử lý.");
            setShowDisputeModal(null);
            setDisputeInfo({ reason: '', description: '' });
            setDisputeFiles([]);
            client.get('/orders/me/purchases').then(res => setPurchases(res.data));
        } catch (error) {
            alert(error.response?.data?.detail || "Lỗi gửi khiếu nại");
        } finally {
            setDisputeSubmitting(false);
        }
    };

    const handleReview = async () => {
        try {
            await client.post(`/orders/${showReviewModal}/complete`, reviewInfo);
            alert("Đã gửi đánh giá thành công!");
            setShowReviewModal(null);
            client.get('/orders/me/purchases').then(res => setPurchases(res.data));
        } catch (error) {
            alert(error.response?.data?.detail || "Lỗi gửi đánh giá");
        }
    };

    const handleLogout = () => {
        localStorage.removeItem('token');
        navigate('/login');
    };

    const handleDeposit = async () => {
        const amountNum = Number(depositAmount);
        if (!depositAmount || !Number.isInteger(amountNum) || amountNum < 20000 || amountNum > 10000000) {
            setDepositError("Số tiền phải từ 20.000 đến 10.000.000 VNĐ.");
            return;
        }
        setDepositLoading(true); setDepositError('');
        try {
            const res = await client.post('/wallets/deposit/stripe', { amount: amountNum });
            window.location.assign(res.data.checkout_url);
        } catch (error) {
            setDepositError(error.response?.data?.detail || "Lỗi tạo phiên thanh toán.");
        } finally { setDepositLoading(false); }
    };

    useEffect(() => {
        let timer;
        if (countdown > 0) {
            timer = setTimeout(() => setCountdown(countdown - 1), 1000);
        }
        return () => clearTimeout(timer);
    }, [countdown]);

    const setupRecaptcha = () => {
        if (!window.recaptchaVerifier) {
            window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
                'size': 'invisible',
            });
        }
    };

    const handleSendOTP = async () => {
        const phoneToUse = profile?.phone_number;
        if (!phoneToUse) {
            alert('Lỗi: Tài khoản của bạn không có số điện thoại.');
            return;
        }
        setPinLoading(true);
        try {
            setupRecaptcha();
            const formattedPhone = phoneToUse.startsWith('0') ? '+84' + phoneToUse.slice(1) : phoneToUse;
            const appVerifier = window.recaptchaVerifier;
            const confirmation = await signInWithPhoneNumber(auth, formattedPhone, appVerifier);
            setConfirmationResult(confirmation);
            setPinStep(2);
            setCountdown(60);
        } catch (error) {
            console.error(error);
            alert('Lỗi gửi OTP: ' + error.message);
        } finally {
            setPinLoading(false);
        }
    };

    const handleVerifyOTP = async () => {
        if (!otp) {
            alert('Vui lòng nhập mã OTP');
            return;
        }
        setPinLoading(true);
        try {
            await confirmationResult.confirm(otp);
            setPinStep(3);
        } catch (error) {
            console.error(error);
            alert('Mã OTP không đúng hoặc đã hết hạn.');
        } finally {
            setPinLoading(false);
        }
    };

    const handleSetupPIN = async () => {
        if (newPin.length !== 6) {
            alert('Mã PIN phải gồm đúng 6 chữ số.');
            return;
        }
        setPinLoading(true);
        try {
            const idToken = await auth.currentUser.getIdToken();
            await client.post('/wallets/pin/setup', {
                firebase_id_token: idToken,
                new_pin: newPin
            });
            alert('Thiết lập mã PIN thành công!');
            if (profile && profile.wallet) {
                setProfile({...profile, wallet: {...profile.wallet, has_pin: true}});
            }
            closePinModal();
        } catch (error) {
            alert(error.response?.data?.detail || 'Lỗi thiết lập mã PIN');
        } finally {
            setPinLoading(false);
        }
    };

    const closePinModal = () => {
        setShowPinModal(false);
        setPinStep(1);
        setOtp('');
        setNewPin('');
        setPhoneNumber('');
        if (window.recaptchaVerifier) {
            window.recaptchaVerifier.clear();
            window.recaptchaVerifier = null;
        }
    };

    if(!profile) return <div className="p-20 text-center uppercase tracking-widest text-muted">Đang tải hồ sơ...</div>;

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 relative animate-fade-in">
            {/* Top Collector Header */}
            <div className="bg-gradient-to-r from-mahogany-deep via-[#3A2B20] to-mahogany-deep text-parchment p-8 sm:p-10 rounded-sm border border-gold/30 shadow-luxury mb-10 flex flex-col md:flex-row items-center justify-between gap-6">
                <div className="flex flex-col sm:flex-row items-center gap-6 text-center sm:text-left">
                    <div className="w-20 h-20 rounded-full bg-mahogany border-2 border-gold flex items-center justify-center text-gold font-serif font-bold text-3xl shadow-lg shrink-0">
                        {profile.full_name ? profile.full_name.charAt(0).toUpperCase() : <UserIcon className="w-8 h-8 text-gold" />}
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-1.5">
                            <span className="text-[10px] uppercase tracking-[0.2em] text-gold font-bold">Hồ Sơ Nhà Sưu Tầm</span>
                            <span className="bg-gold/20 text-gold-light border border-gold/40 text-[9px] uppercase px-2 py-0.5 rounded-sm font-semibold">
                                Hội Viên Danh Dự
                            </span>
                        </div>
                        <h1 className="text-2xl sm:text-3xl font-serif text-white font-bold mb-1">{profile.full_name}</h1>
                        <p className="text-xs text-[#CFC7C0] font-mono">{profile.email} {profile.phone_number ? `• ${profile.phone_number}` : ''}</p>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <div className="bg-white/10 backdrop-blur-sm border border-gold/40 px-5 py-3 rounded-sm text-center">
                        <span className="text-[9px] uppercase tracking-widest text-[#D4CFC9] block mb-0.5">Điểm Uy Tín Sàn</span>
                        <span className="text-xl font-serif font-bold text-gold flex items-center justify-center gap-1.5">
                            <Award className="w-4 h-4 text-gold" /> {profile.reputation_score} / 100
                        </span>
                    </div>
                    <div className="bg-white/10 backdrop-blur-sm border border-gold/40 px-5 py-3 rounded-sm text-center">
                        <span className="text-[9px] uppercase tracking-widest text-[#D4CFC9] block mb-0.5">Xác Thực eKYC</span>
                        <span className={`text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1 mt-1 ${profile.verification_status === 'VERIFIED' ? 'text-emerald-400' : 'text-amber-300'}`}>
                            <ShieldCheck className="w-3.5 h-3.5" /> {profile.verification_status}
                        </span>
                    </div>
                </div>
            </div>
            
            {showSuccessPopup && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-sm w-full p-8 shadow-2xl border border-borderline text-center rounded-sm">
                        <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4 border border-green-200">
                            <ShieldCheck className="w-8 h-8 text-green-600" />
                        </div>
                        <h3 className="text-2xl font-serif text-charcoal mb-2 font-bold">Thành Công!</h3>
                        <p className="text-sm text-muted mb-6">Bạn đã nạp thêm ngân lượng thành công.</p>
                        <button onClick={() => setShowSuccessPopup(false)} className="btn-luxury-gold w-full py-3 text-xs">
                            Hoàn tất
                        </button>
                    </div>
                </div>
            )}

            {showDepositModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 shadow-2xl border border-borderline rounded-sm">
                        <h3 className="text-2xl font-serif text-charcoal mb-6 border-b border-borderline pb-4 font-bold">Nạp Thêm Ngân Lượng</h3>
                        <div className="space-y-6">
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Số tiền cần nạp (VNĐ)</label>
                                <input 
                                    type="number" 
                                    min="20000"
                                    step="10000"
                                    placeholder="Ví dụ: 100000" 
                                    className="input-luxury w-full font-mono text-base font-bold"
                                    value={depositAmount}
                                    onChange={(e) => setDepositAmount(e.target.value)}
                                />
                                <div className="grid grid-cols-4 gap-2 mt-3">
                                    {[20000, 50000, 100000, 200000, 500000, 1000000].map(val => (
                                        <button 
                                            key={val} 
                                            type="button" 
                                            onClick={() => setDepositAmount(val.toString())}
                                            className="border border-borderline py-1.5 text-xs hover:border-gold hover:bg-parchment text-charcoal font-medium rounded-sm transition-all"
                                        >
                                            {val.toLocaleString('vi-VN')}đ
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="rounded-sm border border-borderline bg-parchment p-3 text-xs text-muted">Thanh toán bảo mật qua Stripe Checkout · Thẻ thử nghiệm Sandbox</div>
                            {depositError && <p role="alert" className="text-sm text-red-700">{depositError}</p>}
                            <div className="pt-2">
                                <button 
                                    type="button"
                                    onClick={handleDeposit} 
                                    disabled={depositLoading}
                                    className="btn-luxury-gold w-full py-3.5 text-xs font-bold disabled:opacity-60"
                                >
                                    {depositLoading ? 'Đang kết nối Stripe…' : 'Thanh toán bằng Stripe'}
                                </button>
                            </div>
                            <div className="pt-2 border-t border-borderline">
                                <button onClick={() => setShowDepositModal(false)} className="w-full border border-borderline py-2.5 text-xs uppercase tracking-widest font-bold hover:bg-gray-50 rounded-sm">Hủy</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showPinModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 shadow-2xl border border-borderline rounded-sm">
                        <h3 className="text-2xl font-serif text-charcoal mb-6 border-b border-borderline pb-4 font-bold">Cài đặt Mã PIN Bảo mật</h3>
                        
                        <div id="recaptcha-container" className="mb-4"></div>

                        {pinStep === 1 && (
                            <div className="space-y-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Số điện thoại xác thực</label>
                                    <div className="input-luxury w-full bg-gray-100 text-charcoal opacity-70 cursor-not-allowed font-mono">
                                        {profile?.phone_number}
                                    </div>
                                    <p className="text-[10px] text-muted mt-2 italic">Mã OTP sẽ được gửi qua SMS đến số điện thoại đăng ký tài khoản của bạn.</p>
                                </div>
                                <div className="flex gap-4 pt-4 border-t border-borderline">
                                    <button onClick={closePinModal} className="flex-1 border border-borderline py-3 text-xs uppercase tracking-widest font-bold hover:bg-gray-50 rounded-sm">Hủy</button>
                                    <button onClick={handleSendOTP} disabled={pinLoading} className="flex-1 btn-luxury-gold py-3 text-xs font-bold disabled:opacity-50">
                                        {pinLoading ? <Loader className="w-4 h-4 animate-spin mx-auto" /> : 'Gửi mã OTP'}
                                    </button>
                                </div>
                            </div>
                        )}

                        {pinStep === 2 && (
                            <div className="space-y-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Nhập mã OTP</label>
                                    <input 
                                        type="text" 
                                        placeholder="6 chữ số" 
                                        className="input-luxury w-full bg-[#FAF7F2] text-center tracking-[0.5em] text-lg font-bold"
                                        value={otp}
                                        onChange={(e) => setOtp(e.target.value)}
                                        maxLength={6}
                                    />
                                    <div className="text-center mt-4">
                                        {countdown > 0 ? (
                                            <span className="text-xs text-muted">Gửi lại sau {countdown}s</span>
                                        ) : (
                                            <button onClick={handleSendOTP} disabled={pinLoading} className="text-xs text-gold-dark font-bold uppercase tracking-widest hover:underline">Gửi lại mã OTP</button>
                                        )}
                                    </div>
                                </div>
                                <div className="flex gap-4 pt-4 border-t border-borderline">
                                    <button onClick={closePinModal} className="flex-1 border border-borderline py-3 text-xs uppercase tracking-widest font-bold hover:bg-gray-50 rounded-sm">Hủy</button>
                                    <button onClick={handleVerifyOTP} disabled={pinLoading} className="flex-1 btn-luxury-gold py-3 text-xs font-bold disabled:opacity-50">
                                        {pinLoading ? <Loader className="w-4 h-4 animate-spin mx-auto" /> : 'Xác thực OTP'}
                                    </button>
                                </div>
                            </div>
                        )}

                        {pinStep === 3 && (
                            <div className="space-y-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Mã PIN Mới (6 chữ số)</label>
                                    <input 
                                        type="password" 
                                        placeholder="••••••" 
                                        className="input-luxury w-full bg-[#FAF7F2] text-center tracking-[0.5em] text-2xl font-bold"
                                        value={newPin}
                                        onChange={(e) => setNewPin(e.target.value)}
                                        maxLength={6}
                                    />
                                </div>
                                <div className="flex gap-4 pt-4 border-t border-borderline">
                                    <button onClick={closePinModal} className="flex-1 border border-borderline py-3 text-xs uppercase tracking-widest font-bold hover:bg-gray-50 rounded-sm">Hủy</button>
                                    <button onClick={handleSetupPIN} disabled={pinLoading} className="flex-1 btn-luxury-dark py-3 text-xs font-bold disabled:opacity-50">
                                        {pinLoading ? <Loader className="w-4 h-4 animate-spin mx-auto" /> : 'Lưu mã PIN'}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {showShippingModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 shadow-2xl border border-borderline rounded-sm">
                        <h3 className="text-2xl font-serif text-charcoal mb-6 border-b border-borderline pb-4 font-bold">Cập nhật vận đơn</h3>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-1 font-bold">Đơn vị vận chuyển</label>
                                <input 
                                    type="text" 
                                    placeholder="VD: GHTK, Viettel Post, DHL..." 
                                    className="input-luxury w-full"
                                    value={shippingInfo.carrier_name}
                                    onChange={(e) => setShippingInfo({...shippingInfo, carrier_name: e.target.value})}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-1 font-bold">Mã vận đơn (Tracking Number)</label>
                                <input 
                                    type="text" 
                                    placeholder="Nhập mã số vận đơn của bạn" 
                                    className="input-luxury w-full font-mono"
                                    value={shippingInfo.tracking_number}
                                    onChange={(e) => setShippingInfo({...shippingInfo, tracking_number: e.target.value})}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-1 font-bold">Ngày dự kiến giao tới</label>
                                <input 
                                    type="date" 
                                    className="input-luxury w-full"
                                    value={shippingInfo.estimated_delivery}
                                    onChange={(e) => setShippingInfo({...shippingInfo, estimated_delivery: e.target.value})}
                                />
                            </div>
                            <div className="flex gap-4 pt-4 border-t border-borderline">
                                <button onClick={() => setShowShippingModal(null)} className="flex-1 border border-borderline py-2.5 text-xs uppercase tracking-widest font-bold hover:bg-gray-50 rounded-sm">Hủy</button>
                                <button onClick={handleUpdateShipping} className="flex-1 btn-luxury-gold py-2.5 text-xs font-bold">Xác nhận gửi</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showDisputeModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div role="dialog" aria-modal="true" aria-labelledby="dispute-title" className="max-h-[92vh] overflow-y-auto bg-white max-w-md w-full p-6 shadow-2xl border border-borderline rounded-sm">
                        <h3 id="dispute-title" className="text-2xl font-serif text-charcoal mb-2 border-b border-borderline pb-4 font-bold">Gửi khiếu nại đơn hàng</h3>
                        <p className="text-[11px] text-muted mb-5 leading-relaxed">
                            Sàn giữ tiền trong lúc Admin xem xét. Nếu khiếu nại được chấp nhận, bạn sẽ nhận lại toàn bộ tiền vào ví. Nếu bị từ chối, người bán sẽ nhận tiền sau khi trừ phí sàn.
                        </p>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-1 font-bold">Lý do khiếu nại</label>
                                <input
                                    type="text"
                                    placeholder="VD: Sản phẩm bị vỡ, sai mô tả, thiếu phụ kiện..."
                                    className="input-luxury w-full"
                                    maxLength={1000}
                                    value={disputeInfo.reason}
                                    onChange={(e) => setDisputeInfo({ ...disputeInfo, reason: e.target.value })}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-1 font-bold">Mô tả chi tiết</label>
                                <textarea
                                    rows="3"
                                    placeholder="Mô tả rõ tình trạng sản phẩm khi nhận..."
                                    className="input-luxury w-full resize-none"
                                    maxLength={2000}
                                    value={disputeInfo.description}
                                    onChange={(e) => setDisputeInfo({ ...disputeInfo, description: e.target.value })}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-1 font-bold">Ảnh bằng chứng (tùy chọn, có thể chọn nhiều ảnh)</label>
                                <input
                                    type="file"
                                    multiple
                                    accept="image/jpeg,image/png,image/webp"
                                    className="w-full text-xs text-muted file:mr-3 file:py-2 file:px-3 file:rounded-sm file:border file:border-borderline file:bg-parchment file:text-xs file:font-semibold"
                                    onChange={(e) => setDisputeFiles(Array.from(e.target.files || []))}
                                />
                                {disputeFiles.length > 0 && (
                                    <p className="text-[11px] text-emerald-700 mt-1">Đã chọn {disputeFiles.length} ảnh bằng chứng</p>
                                )}
                            </div>
                            <div className="flex gap-4 pt-4 border-t border-borderline">
                                <button
                                    type="button"
                                    disabled={disputeSubmitting}
                                    onClick={() => {
                                        setShowDisputeModal(null);
                                        setDisputeInfo({ reason: '', description: '' });
                                        setDisputeFiles([]);
                                    }}
                                    className="flex-1 border border-borderline py-2.5 text-xs uppercase tracking-widest font-bold hover:bg-gray-50 rounded-sm"
                                >
                                    Hủy
                                </button>
                                <button
                                    type="button"
                                    disabled={disputeSubmitting}
                                    onClick={handleCreateDispute}
                                    className="flex-1 bg-seal text-white py-2.5 text-xs uppercase tracking-widest font-bold hover:opacity-90 rounded-sm disabled:opacity-50"
                                >
                                    {disputeSubmitting ? 'Đang gửi...' : 'Gửi khiếu nại'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showReviewModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 shadow-2xl border border-borderline rounded-sm">
                        <h3 className="text-2xl font-serif text-charcoal mb-2 border-b border-borderline pb-4 font-bold">Đánh giá hiện vật</h3>
                        <p className="text-[10px] text-muted uppercase tracking-widest mb-6">Trải nghiệm của bạn giúp cộng đồng tin cậy hơn</p>
                        
                        <div className="space-y-6">
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-3 font-bold text-center">Mức độ hài lòng ({reviewInfo.rating} sao)</label>
                                <div className="flex justify-center gap-2 text-gold">
                                    {[1, 2, 3, 4, 5].map(star => (
                                        <button 
                                            key={star} 
                                            onClick={() => setReviewInfo({...reviewInfo, rating: star})}
                                            className="text-2xl hover:scale-125 transition-transform"
                                        >
                                            {star <= reviewInfo.rating ? '★' : '☆'}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Cảm nhận chi tiết</label>
                                <textarea 
                                    rows="4"
                                    placeholder="Vật phẩm có đúng như mô tả? Đóng gói như thế nào?..." 
                                    className="input-luxury w-full resize-none"
                                    value={reviewInfo.comment}
                                    onChange={(e) => setReviewInfo({...reviewInfo, comment: e.target.value})}
                                />
                            </div>
                            <div className="flex gap-4 pt-4 border-t border-borderline">
                                <button onClick={() => setShowReviewModal(null)} className="flex-1 border border-borderline py-2.5 text-xs uppercase tracking-widest font-bold hover:bg-gray-50 rounded-sm">Hủy</button>
                                <button onClick={handleReview} className="flex-1 btn-luxury-dark py-2.5 text-xs font-bold">Gửi đánh giá</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <div className="flex flex-col lg:flex-row gap-10">
                 {/* Cột Trái: Quản lý ngân lượng & Bảo mật */}
                 <div className="w-full lg:w-1/3 space-y-6">
                      <div className="bg-white border border-borderline p-7 rounded-sm shadow-luxury">
                           <h3 className="font-serif text-lg font-bold mb-4 text-charcoal flex items-center gap-2 border-b border-borderline pb-3">
                               <WalletIcon className="w-5 h-5 text-gold-dark"/> 
                               <span>Quản Lý Ngân Lượng</span>
                           </h3>
                           <div className="space-y-4 mb-6">
                               <div className="bg-parchment p-3 rounded-sm border border-borderline">
                                   <span className="text-[10px] uppercase tracking-widest text-muted block mb-0.5">Số dư khả dụng</span>
                                   <span className="text-2xl font-serif font-bold text-charcoal">
                                       {(profile.wallet?.available_balance || 0).toLocaleString('vi-VN')} <span className="text-xs font-sans text-muted">đ</span>
                                   </span>
                               </div>
                               <div className="bg-parchment p-3 rounded-sm border border-borderline">
                                   <span className="text-[10px] uppercase tracking-widest text-muted block mb-0.5">Đóng băng (Ký quỹ Escrow)</span>
                                   <span className="text-xl font-serif font-bold text-mahogany">
                                       {(profile.wallet?.frozen_balance || 0).toLocaleString('vi-VN')} <span className="text-xs font-sans text-muted">đ</span>
                                   </span>
                               </div>
                           </div>
                           <button onClick={() => setShowDepositModal(true)} className="w-full btn-luxury-gold py-3 text-xs mb-3">
                               Nạp Thêm Tiền Vào Ví
                           </button>
                           <div className="mt-5 border-t border-borderline pt-4">
                               <h4 className="mb-2 text-[10px] font-bold uppercase tracking-widest text-muted">Lịch sử ví</h4>
                               {walletTransactions.length ? <div className="max-h-48 space-y-2 overflow-y-auto">{walletTransactions.map(tx => <div key={tx._id} className="flex items-center justify-between gap-3 border-b border-borderline/60 py-2 text-xs"><span className="truncate text-muted">{tx._id} · {tx.status}</span><strong className="whitespace-nowrap">{Number(tx.amount || 0).toLocaleString('vi-VN')} đ</strong></div>)}</div> : <p className="text-xs text-muted">Chưa có giao dịch ví.</p>}
                           </div>

                           {/* PIN Status */}
                           <div className="pt-4 border-t border-borderline">
                               {profile.wallet?.has_pin ? (
                                   <>
                                       <div className="flex items-center justify-between text-xs mb-3">
                                           <span className="text-muted flex items-center gap-1.5 font-medium"><Lock className="w-4 h-4 text-emerald-600"/> Mã PIN Giao Dịch</span>
                                           <span className="font-bold text-emerald-700 uppercase tracking-widest text-[9px] bg-emerald-50 px-2 py-0.5 border border-emerald-200 rounded-sm">Đã kích hoạt</span>
                                       </div>
                                       <div className="flex gap-2">
                                           <button onClick={() => setShowPinModal(true)} className="flex-1 bg-mahogany text-white text-[10px] uppercase tracking-widest font-bold py-2 rounded-sm hover:bg-mahogany-dark transition-colors">Đổi PIN</button>
                                           <button onClick={() => setShowPinModal(true)} className="flex-1 border border-borderline text-[10px] uppercase tracking-widest font-bold text-muted hover:bg-gray-50 transition-colors rounded-sm">Quên PIN</button>
                                       </div>
                                   </>
                               ) : (
                                   <button onClick={() => setShowPinModal(true)} className="w-full flex items-center justify-center gap-2 border border-borderline text-xs py-2.5 uppercase tracking-widest font-bold hover:bg-gray-50 transition-colors rounded-sm text-charcoal">
                                       <Lock className="w-3.5 h-3.5 text-gold-dark" /> Cài đặt mã PIN Bảo mật
                                   </button>
                               )}
                           </div>
                      </div>

                      {/* eKYC Status Card */}
                      <div className="bg-white border border-borderline p-7 rounded-sm shadow-luxury">
                           <div className="flex justify-between items-center mb-4 border-b border-borderline pb-3">
                                <h3 className="font-serif text-lg font-bold text-charcoal">Thẩm Định Danh Tính</h3>
                                <ShieldCheck className={`w-5 h-5 ${profile.verification_status === 'VERIFIED' ? 'text-emerald-600' : 'text-amber-500'}`} />
                           </div>
                           
                           <div className="space-y-4">
                                <div className="flex items-center justify-between text-xs">
                                    <span className="text-muted">Cấp độ xác thực:</span>
                                    <strong className={`uppercase tracking-widest text-[10px] px-2.5 py-1 rounded-sm border ${profile.verification_status === 'VERIFIED' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                                        {profile.verification_status}
                                    </strong>
                                </div>
                                {profile.verification_status !== 'VERIFIED' && (
                                     <button 
                                        onClick={() => navigate('/ekyc')}
                                        className="w-full btn-luxury-dark py-2.5 text-xs text-center block mt-2"
                                     >
                                         Khởi động Thẩm định eKYC
                                     </button>
                                )}
                           </div>
                      </div>

                      {profile.is_admin && (
                           <div className="bg-mahogany-deep text-parchment p-6 rounded-sm border border-gold/40 shadow-luxury">
                                <h3 className="font-serif text-lg mb-2 text-gold font-bold">Khu Vực Quản Trị Sàn</h3>
                                <p className="text-xs text-[#CFC7C0] mb-4">Bạn có quyền giải quyết tranh chấp ký quỹ Escrow và xử lý khiếu nại.</p>
                                <button onClick={() => navigate('/admin/disputes')} className="btn-luxury-gold py-2.5 text-xs w-full text-center">
                                     Xử Lý Tranh Chấp Escrow
                                </button>
                           </div>
                      )}
                 </div>

                 {/* Cột Phải: Bảng Lịch sử Mua & Bán */}
                 <div className="w-full lg:w-2/3 space-y-8">
                      {/* Lịch sử Mua */}
                      <div className="bg-white border border-borderline p-7 rounded-sm shadow-luxury">
                           <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6 text-charcoal font-bold flex items-center justify-between">
                               <span>Lịch Sử Trúng Thầu (Đơn Hàng Mua)</span>
                               <span className="text-xs font-sans text-muted font-normal">{purchases.length} đơn</span>
                           </h3>
                           <div className="overflow-x-auto">
                               <table className="w-full text-left border-collapse">
                                   <thead>
                                       <tr className="border-b border-borderline text-[10px] uppercase tracking-widest text-muted">
                                           <th className="pb-3 font-bold">Hiện Vật</th>
                                           <th className="pb-3 font-bold">Thời gian</th>
                                           <th className="pb-3 font-bold text-right">Tổng tiền</th>
                                           <th className="pb-3 font-bold text-center">Trạng thái</th>
                                           <th className="pb-3 font-bold text-center">Hành Động</th>
                                       </tr>
                                   </thead>
                                   <tbody>
                                       {purchases.map(p => (
                                           <tr key={p.invoice_id} className="border-b border-borderline/60 hover:bg-parchment/40 text-sm">
                                               <td className="py-3.5 font-serif font-bold text-charcoal">
                                                    <div>{p.auction_name}</div>
                                                    <DisputeResult order={p} />
                                               </td>
                                               <td className="py-3.5 text-muted text-xs">{p.created_at}</td>
                                               <td className="py-3.5 text-right font-serif font-bold text-mahogany">{p.total_amount.toLocaleString('vi-VN')} đ</td>
                                               <td className="py-3.5 text-center">
                                                    <span className={`text-[9px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-sm border ${p.is_invoice && p.status === 'PENDING' ? 'border-red-300 text-red-600 bg-red-50' : p.status === 'DISPUTED' ? 'border-amber-300 text-amber-700 bg-amber-50' : p.status === 'REFUNDED' ? 'border-blue-300 text-blue-700 bg-blue-50' : 'border-borderline text-charcoal bg-parchment'}`}>
                                                        {p.is_invoice ? (invoiceStatuses[p.status] || p.status) : (orderStatuses[p.status] || p.status)}
                                                    </span>
                                               </td>
                                               <td className="py-3.5 text-center">
                                                    {p.is_invoice && p.status === 'PENDING' && (
                                                        <button onClick={() => navigate(`/invoices/${p.invoice_id}/checkout`)} className="bg-mahogany text-white px-3 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-mahogany-dark rounded-sm shadow-sm">
                                                            Thanh Toán
                                                        </button>
                                                    )}
                                                    {!p.is_invoice && p.status === 'SHIPPING' && (
                                                        <div className="flex items-center justify-center gap-1.5">
                                                            <button disabled={!!confirmingOrder} onClick={() => handleConfirmReceipt(p.order_id)} className="bg-gold text-mahogany-deep px-2.5 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-gold-bright rounded-sm shadow-sm">
                                                                {confirmingOrder === p.order_id ? 'Đang xử lý…' : 'Đã nhận hàng'}
                                                            </button>
                                                            <button disabled={!!confirmingOrder} onClick={() => setShowDisputeModal(p.order_id)} className="border border-seal text-seal px-2.5 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-red-50 rounded-sm">
                                                                Khiếu nại
                                                            </button>
                                                        </div>
                                                    )}
                                                    {!p.is_invoice && (p.status === 'RECEIVED' || (p.status === 'COMPLETED' && !p.has_review)) && (
                                                        <button onClick={() => setShowReviewModal(p.order_id)} className="border border-mahogany text-mahogany px-3 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-mahogany hover:text-white rounded-sm transition-colors">
                                                            Đánh giá
                                                        </button>
                                                    )}
                                                    {!p.is_invoice && p.status === 'DISPUTED' && (
                                                        <span className="text-[10px] font-semibold text-amber-700">Chờ Admin xử lý</span>
                                                    )}
                                               </td>
                                           </tr>
                                       ))}
                                       {purchases.length === 0 && (
                                           <tr>
                                               <td colSpan="5" className="py-8 text-center text-xs text-muted">Chưa có lịch sử trúng thầu hiện vật.</td>
                                           </tr>
                                       )}
                                   </tbody>
                               </table>
                           </div>
                      </div>

                      {/* Lịch sử Bán */}
                      <div className="bg-white border border-borderline p-7 rounded-sm shadow-luxury">
                           <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6 text-charcoal font-bold flex items-center justify-between">
                               <span>Lịch Sử Bán Hiện Vật (Đơn Hàng Bán)</span>
                               <span className="text-xs font-sans text-muted font-normal">{sales.length} đơn</span>
                           </h3>
                           <div className="overflow-x-auto">
                               <table className="w-full text-left border-collapse">
                                   <thead>
                                       <tr className="border-b border-borderline text-[10px] uppercase tracking-widest text-muted">
                                           <th className="pb-3 font-bold">Hiện Vật</th>
                                           <th className="pb-3 font-bold">Thời gian</th>
                                           <th className="pb-3 font-bold text-right">Tổng tiền</th>
                                           <th className="pb-3 font-bold text-center">Trạng thái</th>
                                           <th className="pb-3 font-bold text-center">Hành Động</th>
                                       </tr>
                                   </thead>
                                   <tbody>
                                       {sales.map(s => (
                                           <tr key={s.order_id} className="border-b border-borderline/60 hover:bg-parchment/40 text-sm">
                                               <td className="py-3.5 font-serif font-bold text-charcoal">
                                                    <div>{s.auction_name}</div>
                                                    <DisputeResult order={s} />
                                               </td>
                                               <td className="py-3.5 text-muted text-xs">{s.created_at}</td>
                                               <td className="py-3.5 text-right font-serif font-bold text-mahogany">{s.total_amount.toLocaleString('vi-VN')} đ</td>
                                               <td className="py-3.5 text-center">
                                                    <span className="text-[9px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-sm border border-borderline text-charcoal bg-parchment">
                                                        {orderStatuses[s.status] || s.status}
                                                    </span>
                                               </td>
                                               <td className="py-3.5 text-center">
                                                    {s.status === 'PENDING_SHIP' && (
                                                        <button 
                                                            onClick={() => setShowShippingModal(s.order_id)} 
                                                            className="bg-gold text-mahogany-deep px-3 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-gold-bright rounded-sm shadow-sm"
                                                        >
                                                            Gửi Hàng
                                                        </button>
                                                    )}
                                               </td>
                                           </tr>
                                       ))}
                                       {sales.length === 0 && (
                                           <tr>
                                               <td colSpan="5" className="py-8 text-center text-xs text-muted">Chưa có lịch sử bán hàng.</td>
                                           </tr>
                                       )}
                                   </tbody>
                               </table>
                           </div>
                      </div>

                      <div className="pt-4">
                          <button onClick={handleLogout} className="flex items-center gap-2 text-seal hover:text-red-700 transition-colors text-xs font-bold uppercase tracking-widest justify-center w-full py-3 border border-borderline hover:bg-red-50 rounded-sm">
                              <LogOut className="w-4 h-4"/> Rời khỏi Không gian nghệ thuật (Đăng xuất)
                          </button>
                      </div>
                 </div>
            </div>
        </div>
    );
}
