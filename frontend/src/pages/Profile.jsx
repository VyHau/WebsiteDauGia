import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import client from '../api/client';
import { LogOut, ShieldCheck, User as UserIcon, Award, Wallet as WalletIcon, Lock, Loader } from 'lucide-react';
import { RecaptchaVerifier, signInWithPhoneNumber } from 'firebase/auth';
import { auth } from '../lib/firebase';

export default function Profile() {
    const navigate = useNavigate();
    const location = useLocation();
    const [profile, setProfile] = useState(null);
    const [purchases, setPurchases] = useState([]);
    const [sales, setSales] = useState([]);
    const [showShippingModal, setShowShippingModal] = useState(null); // Lưu order_id đang cần cập nhật
    const [shippingInfo, setShippingInfo] = useState({ carrier_name: '', tracking_number: '', estimated_delivery: '' });
    const [showReviewModal, setShowReviewModal] = useState(null); 
    const [reviewInfo, setReviewInfo] = useState({ rating: 5, comment: '' });
    const [showDepositModal, setShowDepositModal] = useState(false);
    const [depositAmount, setDepositAmount] = useState(50000);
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
        if (queryParams.get('payment_success') === 'true') {
            setShowSuccessPopup(true);
            // Clean up the URL
            navigate('/profile', { replace: true });
        }
    }, [location, navigate]);

    useEffect(() => {
        client.get('/auth/me')
            .then(res => setProfile(res.data))
            .catch(() => {
                 navigate('/login');
            });
            
        client.get('/orders/me/purchases')
            .then(res => setPurchases(res.data))
            .catch(console.error);

        client.get('/orders/me/sales')
            .then(res => setSales(res.data))
            .catch(console.error);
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
        if(!window.confirm("Bạn xác nhận đã nhận được hàng và hài lòng với sản phẩm?")) return;
        try {
            await client.post(`/orders/${orderId}/confirm-receipt`);
            alert("Xác nhận đã nhận hàng!");
            client.get('/orders/me/purchases').then(res => setPurchases(res.data));
        } catch (error) {
            alert(error.response?.data?.detail || "Lỗi xác nhận");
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

    const handleDeposit = async (provider) => {
        if (!depositAmount || depositAmount < 10000) {
            alert("Vui lòng nhập số tiền hợp lệ (tối thiểu 10.000đ)");
            return;
        }
        try {
            const res = await client.post(`/wallets/deposit/request?amount=${depositAmount}&provider=${provider}`);
            if (res.data.payment_url) {
                window.location.href = res.data.payment_url;
            }
        } catch (error) {
            alert(error.response?.data?.detail || "Lỗi tạo yêu cầu nạp tiền");
        }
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
        if (!phoneNumber) {
            alert('Vui lòng nhập số điện thoại');
            return;
        }
        setPinLoading(true);
        try {
            setupRecaptcha();
            const formattedPhone = phoneNumber.startsWith('0') ? '+84' + phoneNumber.slice(1) : phoneNumber;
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
        <div className="max-w-7xl mx-auto px-6 py-12 relative">
            <h1 className="text-4xl text-serif mb-12 text-charcoal">Hồ Sơ Sưu Tầm</h1>
            
            {showSuccessPopup && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-sm w-full p-8 shadow-2xl border border-borderline text-center">
                        <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4 border border-green-200">
                            <ShieldCheck className="w-8 h-8 text-green-600" />
                        </div>
                        <h3 className="text-2xl font-serif text-charcoal mb-2 italic">Thành Công!</h3>
                        <p className="text-sm text-muted mb-6">Bạn đã nạp thêm ngân lượng thành công.</p>
                        <button onClick={() => setShowSuccessPopup(false)} className="w-full bg-gold text-mahogany-dark py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gold-muted transition-colors">
                            Hoàn tất
                        </button>
                    </div>
                </div>
            )}

            {showDepositModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 shadow-2xl border border-borderline">
                        <h3 className="text-2xl font-serif text-charcoal mb-6 border-b border-borderline pb-4 italic">Nạp Thêm Ngân Lượng</h3>
                        <div className="space-y-6">
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Số tiền cần nạp (VNĐ)</label>
                                <input 
                                    type="number" 
                                    min="10000"
                                    step="10000"
                                    placeholder="Ví dụ: 100000" 
                                    className="input-luxury w-full bg-[#F9F8F6]"
                                    value={depositAmount}
                                    onChange={(e) => setDepositAmount(e.target.value)}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-4 font-bold text-center">Chọn phương thức thanh toán</label>
                                <div className="flex gap-4">
                                    <button onClick={() => handleDeposit('vnpay')} className="flex-1 border border-borderline py-3 flex flex-col items-center justify-center gap-2 hover:bg-gray-50 transition-colors">
                                        <span className="font-bold text-blue-800 text-sm">VNPay</span>
                                    </button>
                                    <button onClick={() => handleDeposit('momo')} className="flex-1 border border-borderline py-3 flex flex-col items-center justify-center gap-2 hover:bg-gray-50 transition-colors">
                                        <span className="font-bold text-pink-600 text-sm">MoMo</span>
                                    </button>
                                </div>
                            </div>
                            <div className="pt-4 border-t border-borderline">
                                <button onClick={() => setShowDepositModal(false)} className="w-full border border-borderline py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gray-50">Hủy</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showPinModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 shadow-2xl border border-borderline">
                        <h3 className="text-2xl font-serif text-charcoal mb-6 border-b border-borderline pb-4 italic">Cài đặt Mã PIN Bảo mật</h3>
                        
                        <div id="recaptcha-container" className="mb-4"></div>

                        {pinStep === 1 && (
                            <div className="space-y-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Số điện thoại xác thực</label>
                                    <input 
                                        type="tel" 
                                        placeholder="Ví dụ: 0901234567" 
                                        className="input-luxury w-full bg-[#F9F8F6]"
                                        value={phoneNumber}
                                        onChange={(e) => setPhoneNumber(e.target.value)}
                                    />
                                    <p className="text-[9px] text-muted mt-2 italic">Mã OTP sẽ được gửi qua SMS đến số điện thoại này.</p>
                                </div>
                                <div className="flex gap-4 pt-4 border-t border-borderline">
                                    <button onClick={closePinModal} className="flex-1 border border-borderline py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gray-50">Hủy</button>
                                    <button onClick={handleSendOTP} disabled={pinLoading} className="flex-1 bg-gold text-mahogany-dark py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gold-muted transition-colors disabled:opacity-50">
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
                                        className="input-luxury w-full bg-[#F9F8F6] text-center tracking-[0.5em] text-lg font-bold"
                                        value={otp}
                                        onChange={(e) => setOtp(e.target.value)}
                                        maxLength={6}
                                    />
                                    <div className="text-center mt-4">
                                        {countdown > 0 ? (
                                            <span className="text-[10px] text-muted">Gửi lại sau {countdown}s</span>
                                        ) : (
                                            <button onClick={handleSendOTP} disabled={pinLoading} className="text-[10px] text-gold font-bold uppercase tracking-widest hover:underline">Gửi lại mã OTP</button>
                                        )}
                                    </div>
                                </div>
                                <div className="flex gap-4 pt-4 border-t border-borderline">
                                    <button onClick={closePinModal} className="flex-1 border border-borderline py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gray-50">Hủy</button>
                                    <button onClick={handleVerifyOTP} disabled={pinLoading} className="flex-1 bg-gold text-mahogany-dark py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gold-muted transition-colors disabled:opacity-50">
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
                                        className="input-luxury w-full bg-[#F9F8F6] text-center tracking-[0.5em] text-2xl"
                                        value={newPin}
                                        onChange={(e) => setNewPin(e.target.value)}
                                        maxLength={6}
                                    />
                                </div>
                                <div className="flex gap-4 pt-4 border-t border-borderline">
                                    <button onClick={closePinModal} className="flex-1 border border-borderline py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gray-50">Hủy</button>
                                    <button onClick={handleSetupPIN} disabled={pinLoading} className="flex-1 bg-mahogany text-white py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-mahogany-dark transition-colors disabled:opacity-50">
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
                    <div className="bg-white max-w-md w-full p-8 shadow-2xl border border-borderline">
                        <h3 className="text-2xl font-serif text-charcoal mb-6 border-b border-borderline pb-4 italic">Cập nhật vận đơn</h3>
                        <div className="space-y-6">
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Đơn vị vận chuyển</label>
                                <input 
                                    type="text" 
                                    placeholder="VD: GHTK, Viettel Post, DHL..." 
                                    className="input-luxury w-full bg-[#F9F8F6]"
                                    value={shippingInfo.carrier_name}
                                    onChange={(e) => setShippingInfo({...shippingInfo, carrier_name: e.target.value})}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Mã vận đơn (Tracking Number)</label>
                                <input 
                                    type="text" 
                                    placeholder="Nhập mã số vận đơn của bạn" 
                                    className="input-luxury w-full bg-[#F9F8F6]"
                                    value={shippingInfo.tracking_number}
                                    onChange={(e) => setShippingInfo({...shippingInfo, tracking_number: e.target.value})}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Ngày dự kiến giao tới</label>
                                <input 
                                    type="date" 
                                    className="input-luxury w-full bg-[#F9F8F6]"
                                    value={shippingInfo.estimated_delivery}
                                    onChange={(e) => setShippingInfo({...shippingInfo, estimated_delivery: e.target.value})}
                                />
                            </div>
                            <div className="flex gap-4 pt-4">
                                <button onClick={() => setShowShippingModal(null)} className="flex-1 border border-borderline py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gray-50">Hủy</button>
                                <button onClick={handleUpdateShipping} className="flex-1 bg-gold text-mahogany-dark py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gold-muted transition-colors">Xác nhận gửi</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showReviewModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white max-w-md w-full p-8 shadow-2xl border border-borderline">
                        <h3 className="text-2xl font-serif text-charcoal mb-2 border-b border-borderline pb-4 italic">Đánh giá hiện vật</h3>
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
                                    className="input-luxury w-full bg-[#F9F8F6] resize-none"
                                    value={reviewInfo.comment}
                                    onChange={(e) => setReviewInfo({...reviewInfo, comment: e.target.value})}
                                />
                            </div>
                            <div className="flex gap-4 pt-4">
                                <button onClick={() => setShowReviewModal(null)} className="flex-1 border border-borderline py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-gray-50">Hủy</button>
                                <button onClick={handleReview} className="flex-1 bg-mahogany text-white py-3 text-[10px] uppercase tracking-widest font-bold hover:bg-mahogany-dark transition-colors">Gửi đánh giá</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <div className="flex flex-col md:flex-row gap-12">
                 <div className="w-full md:w-1/3 space-y-6">
                      <div className="bg-white border border-borderline p-8 flex flex-col items-center text-center">
                           <div className="w-24 h-24 rounded-full bg-[#EFEBE4] flex items-center justify-center mb-4 border border-borderline">
                               <UserIcon className="w-10 h-10 text-muted" />
                           </div>
                           <h2 className="text-xl font-serif text-charcoal">{profile.full_name}</h2>
                           <p className="text-xs text-muted mb-4">{profile.email}</p>
                           <div className="flex items-center gap-2 bg-[#EFEBE4] px-4 py-1 rounded-full text-[10px] uppercase tracking-widest font-bold">
                                <Award className="w-4 h-4 text-gold" /> Uy tín: {profile.reputation_score} / 100
                           </div>
                      </div>

                      <div className="bg-white border border-borderline p-6">
                           <h3 className="font-serif text-lg mb-4 text-charcoal flex items-center gap-2"><WalletIcon className="w-5 h-5"/> Quản lý Ngân lượng</h3>
                           <div className="space-y-4 mb-6">
                               <div className="flex justify-between items-center text-sm border-b border-borderline pb-2">
                                   <span className="text-muted">Khả dụng</span>
                                   <span className="font-bold text-charcoal">{(profile.wallet?.available_balance || 0).toLocaleString('vi-VN')} đ</span>
                               </div>
                               <div className="flex justify-between items-center text-sm border-b border-borderline pb-2">
                                   <span className="text-muted">Đóng băng (Cọc Escrow)</span>
                                   <span className="font-bold text-mahogany">{(profile.wallet?.frozen_balance || 0).toLocaleString('vi-VN')} đ</span>
                               </div>
                           </div>
                           <button onClick={() => setShowDepositModal(true)} className="w-full btn-outline text-[10px] py-3 mb-3">Nạp thêm tiền</button>
                           {profile.wallet?.has_pin ? (
                               <>
                                   <div className="flex items-center justify-between text-sm border-b border-borderline pb-2 mb-4">
                                       <span className="text-muted flex items-center gap-2"><Lock className="w-4 h-4"/> Bảo mật PIN</span>
                                       <span className="font-bold text-green-600 uppercase tracking-widest text-[9px]">Đã thiết lập</span>
                                   </div>
                                   <div className="flex gap-2">
                                       <button onClick={() => setShowPinModal(true)} className="flex-1 bg-charcoal text-white text-[9px] uppercase tracking-widest font-bold py-2 hover:bg-gray-800 transition-colors">Đổi mã PIN</button>
                                       <button onClick={() => setShowPinModal(true)} className="flex-1 border border-borderline text-[9px] uppercase tracking-widest font-bold text-muted hover:bg-gray-50 transition-colors">Quên mã PIN</button>
                                   </div>
                               </>
                           ) : (
                               <button onClick={() => setShowPinModal(true)} className="w-full flex items-center justify-center gap-2 border border-borderline text-[10px] py-3 uppercase tracking-widest font-bold hover:bg-gray-50 transition-colors">
                                   <Lock className="w-3 h-3" /> Cài đặt mã PIN
                               </button>
                           )}
                      </div>
                 </div>

                 <div className="w-full md:w-2/3 space-y-8">
                      <div className="bg-[#F9F8F6] border border-borderline p-8">
                           <div className="flex justify-between items-center mb-6 border-b border-borderline pb-4">
                                <h3 className="font-serif text-xl text-charcoal">Trạng thái Xác thực (eKYC)</h3>
                                <ShieldCheck className={`w-6 h-6 ${profile.verification_status === 'VERIFIED' ? 'text-green-600' : 'text-muted'}`} />
                           </div>
                           
                           <div className="space-y-4">
                                <p className="text-sm">Trạng thái: <strong className="uppercase tracking-widest text-[10px] ml-2 bg-white px-2 py-1 border border-borderline">{profile.verification_status}</strong></p>
                                {profile.verification_status !== 'VERIFIED' && (
                                     <button 
                                        onClick={() => navigate('/ekyc')}
                                        className="bg-gold text-mahogany-dark px-6 py-2 text-xs font-bold uppercase tracking-widest hover:bg-gold-muted transition-colors"
                                     >
                                         Khởi động quy trình Thẩm định
                                     </button>
                                )}
                           </div>
                      </div>

                      {profile.is_admin && (
                           <div className="bg-charcoal text-parchment p-8">
                                <h3 className="font-serif text-xl mb-4 text-gold">Phiên Toà Admin Vô Cực</h3>
                                <p className="text-sm text-muted mb-6">Bạn nắm quyền lực tối cao kiểm soát thế giới đấu giá The Curator.</p>
                                <button onClick={() => navigate('/admin/disputes')} className="bg-gold text-mahogany-dark px-6 py-3 text-xs font-bold uppercase tracking-widest w-full text-center hover:bg-gold-muted transition-colors">
                                     Băng Cực Phán Xét (Xử Tranh Chấp)
                                </button>
                           </div>
                      )}
                      
                      <div className="bg-white border border-borderline p-8">
                           <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6 text-charcoal">Lịch sử Trúng Thầu (Mua)</h3>
                           <div className="overflow-x-auto">
                               <table className="w-full text-left border-collapse">
                                   <thead>
                                       <tr className="border-b border-borderline text-[10px] uppercase tracking-widest text-muted">
                                           <th className="pb-4 font-bold">Hiện Vật</th>
                                           <th className="pb-4 font-bold">Ngày mua</th>
                                           <th className="pb-4 font-bold text-right">Tổng tiền</th>
                                           <th className="pb-4 font-bold text-center">Trạng thái</th>
                                           <th className="pb-4 font-bold text-center">Hành Động</th>
                                       </tr>
                                   </thead>
                                   <tbody>
                                       {purchases.map(p => (
                                           <tr key={p.invoice_id} className="border-b border-borderline hover:bg-parchment/30 text-sm">
                                               <td className="py-4 font-serif text-charcoal">{p.auction_name}</td>
                                               <td className="py-4 text-muted text-xs">{p.created_at}</td>
                                               <td className="py-4 text-right font-semibold text-mahogany">{p.total_amount.toLocaleString('vi-VN')} đ</td>
                                               <td className="py-4 text-center">
                                                    <span className={`text-[9px] uppercase tracking-widest font-bold px-2 py-1 border ${p.is_invoice && p.status === 'PENDING' ? 'border-red-300 text-red-600 bg-red-50' : 'border-borderline text-charcoal'}`}>
                                                        {p.is_invoice ? (p.status === 'PENDING' ? 'CHỜ THANH TOÁN' : p.status) : p.status}
                                                    </span>
                                               </td>
                                               <td className="py-4 text-center">
                                                    {p.is_invoice && p.status === 'PENDING' && (
                                                        <button onClick={() => navigate(`/invoices/${p.invoice_id}/checkout`)} className="bg-mahogany text-white px-3 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-mahogany-dark">
                                                            Thanh Toán
                                                        </button>
                                                    )}
                                                    {!p.is_invoice && p.status === 'SHIPPING' && (
                                                        <button onClick={() => handleConfirmReceipt(p.order_id)} className="bg-gold text-mahogany-dark px-3 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-gold-muted">
                                                            Đã nhận được hàng
                                                        </button>
                                                    )}
                                                    {!p.is_invoice && p.status === 'RECEIVED' && (
                                                        <button onClick={() => setShowReviewModal(p.order_id)} className="bg-mahogany text-white px-3 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-mahogany-dark">
                                                            Đánh giá
                                                        </button>
                                                    )}
                                               </td>
                                           </tr>
                                       ))}
                                   </tbody>
                               </table>
                           </div>
                      </div>

                      <div className="bg-white border border-borderline p-8">
                           <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6 text-charcoal">Lịch sử Bán Hàng</h3>
                           <div className="overflow-x-auto">
                               <table className="w-full text-left border-collapse">
                                   <thead>
                                       <tr className="border-b border-borderline text-[10px] uppercase tracking-widest text-muted">
                                           <th className="pb-4 font-bold">Hiện Vật</th>
                                           <th className="pb-4 font-bold">Ngày bán</th>
                                           <th className="pb-4 font-bold text-right">Tổng tiền</th>
                                           <th className="pb-4 font-bold text-center">Trạng thái</th>
                                           <th className="pb-4 font-bold text-center">Hành Động</th>
                                       </tr>
                                   </thead>
                                   <tbody>
                                       {sales.map(s => (
                                           <tr key={s.order_id} className="border-b border-borderline hover:bg-parchment/30 text-sm">
                                               <td className="py-4 font-serif text-charcoal">{s.auction_name}</td>
                                               <td className="py-4 text-muted text-xs">{s.created_at}</td>
                                               <td className="py-4 text-right font-semibold text-mahogany">{s.total_amount.toLocaleString('vi-VN')} đ</td>
                                               <td className="py-4 text-center">
                                                    <span className="text-[9px] uppercase tracking-widest font-bold px-2 py-1 border border-borderline text-charcoal">
                                                        {s.status}
                                                    </span>
                                               </td>
                                               <td className="py-4 text-center">
                                                    {s.status === 'PENDING_SHIP' && (
                                                        <button 
                                                            onClick={() => setShowShippingModal(s.order_id)} 
                                                            className="bg-gold text-mahogany-dark px-3 py-1 text-[9px] uppercase tracking-widest font-bold hover:bg-gold-muted"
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

                      <button onClick={handleLogout} className="flex items-center gap-2 text-mahogany hover:text-red-700 transition-colors text-sm font-bold uppercase tracking-widest border-t border-borderline pt-6 mt-12 w-full justify-center">
                          <LogOut className="w-4 h-4"/> Rời khỏi Không gian nghệ thuật
                      </button>
                 </div>
            </div>
        </div>
    )
}
