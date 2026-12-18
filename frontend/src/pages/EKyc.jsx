import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import client from '../api/client';
import { ShieldCheck, Upload, AlertCircle, CheckCircle2 } from 'lucide-react';

export default function EKyc() {
    const navigate = useNavigate();
    const [frontImage, setFrontImage] = useState(null);
    const [backImage, setBackImage] = useState(null);
    const [idCardNumber, setIdCardNumber] = useState('');
    const [previews, setPreviews] = useState({ front: null, back: null });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [success, setSuccess] = useState(false);

    const handleFileChange = (e, side) => {
        const file = e.target.files[0];
        if (file) {
            if (side === 'front') {
                setFrontImage(file);
                setPreviews(prev => ({ ...prev, front: URL.createObjectURL(file) }));
            } else {
                setBackImage(file);
                setPreviews(prev => ({ ...prev, back: URL.createObjectURL(file) }));
            }
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!frontImage || !backImage) {
            setError("Vui lòng tải lên cả mặt trước và mặt sau của CCCD");
            return;
        }

        setLoading(true);
        setError(null);

        const formData = new FormData();
        formData.append('front_image', frontImage);
        formData.append('back_image', backImage);
        if (idCardNumber && idCardNumber.trim()) {
            formData.append('id_card_number', idCardNumber.trim());
        }

        try {
            await client.post('/ekyc/verify', formData, {
                headers: {
                    'Content-Type': 'multipart/form-data'
                }
            });
            setSuccess(true);
            setTimeout(() => navigate('/profile'), 3000);
        } catch (err) {
            setError(err.response?.data?.detail || "Có lỗi xảy ra trong quá trình xác thực");
        } finally {
            setLoading(false);
        }
    };

    if (success) {
        return (
            <div className="max-w-2xl mx-auto px-6 py-24 text-center animate-fade-in">
                <div className="w-20 h-20 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-6 border-2 border-emerald-300 shadow-md">
                    <CheckCircle2 className="w-10 h-10 text-emerald-600" />
                </div>
                <span className="seal-stamp mb-4">ĐÃ XÁC THỰC DANH TÍNH</span>
                <h2 className="text-3xl font-serif text-charcoal mb-3 font-bold">Thẩm Định Thành Công!</h2>
                <p className="text-muted text-sm mb-8 leading-relaxed">
                    Hồ sơ định danh của quý nhà sưu tầm đã được hệ thống ghi nhận và cấp quyền tham gia các phiên đấu giá cao cấp. Đang chuyển về hồ sơ cá nhân...
                </p>
                <button onClick={() => navigate('/profile')} className="btn-luxury-gold px-8 py-3 text-xs">
                    Về Trang Hồ Sơ
                </button>
            </div>
        );
    }

    return (
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 animate-fade-in">
            <div className="text-center mb-12 border-b border-borderline pb-8">
                <div className="w-14 h-14 rounded-full bg-mahogany flex items-center justify-center text-gold mx-auto mb-4 border border-gold/40 shadow-sm">
                    <ShieldCheck className="w-7 h-7 text-gold" />
                </div>
                <div className="text-[10px] uppercase tracking-[0.25em] text-gold-dark font-bold mb-1.5">Curator Identity Protocol</div>
                <h1 className="text-3xl sm:text-4xl font-serif text-charcoal font-bold mb-3">Thẩm Định Danh Tính (eKYC)</h1>
                <p className="text-muted text-xs sm:text-sm max-w-xl mx-auto leading-relaxed font-light">
                    Để kích hoạt hạn mức ra giá và tham gia các phiên đấu giá hiện vật giá trị cao, quý nhà sưu tầm vui lòng cung cấp thông tin định danh chính chủ.
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    {/* Mặt trước */}
                    <div className="space-y-3">
                        <label className="block text-[10px] tracking-widest uppercase text-muted font-bold">Mặt trước CCCD / Hộ Chiếu *</label>
                        <div className="relative group border-2 border-dashed border-borderline hover:border-gold rounded-sm overflow-hidden bg-white aspect-[1.6/1] flex flex-col items-center justify-center transition-all shadow-sm">
                            {previews.front ? (
                                <img src={previews.front} alt="Front ID" className="w-full h-full object-cover" />
                            ) : (
                                <div className="text-center p-6">
                                    <div className="w-12 h-12 rounded-full bg-parchment flex items-center justify-center mx-auto mb-3 text-gold-dark">
                                        <Upload className="w-6 h-6" />
                                    </div>
                                    <p className="text-xs text-charcoal font-semibold mb-1">Tải ảnh mặt trước</p>
                                    <p className="text-[10px] text-muted">Hỗ trợ PNG, JPG, JPEG (tối đa 10MB)</p>
                                </div>
                            )}
                            <input 
                                type="file" 
                                accept="image/*" 
                                onChange={(e) => handleFileChange(e, 'front')}
                                className="absolute inset-0 opacity-0 cursor-pointer"
                            />
                        </div>
                    </div>

                    {/* Mặt sau */}
                    <div className="space-y-3">
                        <label className="block text-[10px] tracking-widest uppercase text-muted font-bold">Mặt sau CCCD / Hộ Chiếu *</label>
                        <div className="relative group border-2 border-dashed border-borderline hover:border-gold rounded-sm overflow-hidden bg-white aspect-[1.6/1] flex flex-col items-center justify-center transition-all shadow-sm">
                            {previews.back ? (
                                <img src={previews.back} alt="Back ID" className="w-full h-full object-cover" />
                            ) : (
                                <div className="text-center p-6">
                                    <div className="w-12 h-12 rounded-full bg-parchment flex items-center justify-center mx-auto mb-3 text-gold-dark">
                                        <Upload className="w-6 h-6" />
                                    </div>
                                    <p className="text-xs text-charcoal font-semibold mb-1">Tải ảnh mặt sau</p>
                                    <p className="text-[10px] text-muted">Hỗ trợ PNG, JPG, JPEG (tối đa 10MB)</p>
                                </div>
                            )}
                            <input 
                                type="file" 
                                accept="image/*" 
                                onChange={(e) => handleFileChange(e, 'back')}
                                className="absolute inset-0 opacity-0 cursor-pointer"
                            />
                        </div>
                    </div>
                </div>

                {/* Ô nhập số CCCD dự phòng */}
                <div className="bg-white border border-borderline p-6 rounded-sm shadow-luxury space-y-3">
                    <label className="block text-[10px] tracking-widest uppercase text-gold-dark font-bold">
                        Số CCCD (12 chữ số) - Tuỳ chọn / Dự phòng:
                    </label>
                    <p className="text-xs text-muted leading-relaxed">
                        Hệ thống ưu tiên sử dụng AI FPT Vision để trích xuất tự động từ ảnh chụp. Trong trường hợp dịch vụ AI quá tải, số bạn nhập tại đây sẽ được dùng để xử lý.
                    </p>
                    <input 
                        type="text" 
                        value={idCardNumber} 
                        onChange={(e) => setIdCardNumber(e.target.value.replace(/\D/g, ''))}
                        placeholder="Ví dụ: 079205012345 (12 số)"
                        maxLength={12}
                        className="input-luxury w-full font-mono tracking-widest text-base font-bold"
                    />
                </div>

                {error && (
                    <div className="bg-red-50 border border-red-200 p-4 rounded-sm flex items-start gap-3">
                        <AlertCircle className="w-5 h-5 text-seal shrink-0 mt-0.5" />
                        <p className="text-xs text-seal leading-relaxed">{error}</p>
                    </div>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-6">
                    <button 
                        type="submit" 
                        disabled={loading}
                        className={`btn-luxury-gold px-12 py-3.5 text-xs font-bold w-full sm:w-auto shadow-md ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                        {loading ? 'Đang Xử Lý Phân Tích...' : 'Bắt Đầu Thẩm Định Danh Tính'}
                    </button>
                    <button 
                        type="button" 
                        onClick={() => navigate('/profile')}
                        className="border border-borderline text-charcoal hover:bg-white px-8 py-3 text-xs uppercase tracking-widest font-bold rounded-sm transition-colors w-full sm:w-auto"
                    >
                        Để sau, tôi sẽ quay lại
                    </button>
                </div>
            </form>

            <div className="mt-16 bg-white border border-borderline p-8 rounded-sm shadow-luxury">
                <h3 className="font-serif text-lg text-charcoal mb-4 font-bold">Tại sao cần xác thực danh tính?</h3>
                <ul className="space-y-3 text-xs text-muted list-disc pl-5 leading-relaxed font-light">
                    <li>Đảm bảo tính minh bạch và uy tín cho toàn bộ cộng đồng sưu tầm di sản hoàng gia.</li>
                    <li>Kích hoạt quyền lợi tham gia các phiên đấu giá đặc biệt với vật phẩm giá trị cao.</li>
                    <li>Bảo vệ tài khoản ví và các giao dịch thanh toán Escrow an toàn tuyệt đối.</li>
                    <li>Dữ liệu được mã hóa đa tầng và chỉ sử dụng cho mục đích xác minh tư cách thành viên.</li>
                </ul>
            </div>
        </div>
    );
}
