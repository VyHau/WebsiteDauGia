import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import client from '../api/client';
import { ShieldCheck, Upload, AlertCircle, CheckCircle2 } from 'lucide-react';

export default function EKyc() {
    const navigate = useNavigate();
    const [frontImage, setFrontImage] = useState(null);
    const [backImage, setBackImage] = useState(null);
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
            <div className="max-w-2xl mx-auto px-6 py-24 text-center">
                <div className="flex justify-center mb-6">
                    <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center">
                        <CheckCircle2 className="w-12 h-12 text-green-600" />
                    </div>
                </div>
                <h2 className="text-3xl font-serif text-charcoal mb-4">Xác Thực Thành Công!</h2>
                <p className="text-muted mb-8">Thông tin của bạn đã được hệ thống ghi nhận. Bạn sẽ được chuyển về trang hồ sơ trong giây lát.</p>
                <button onClick={() => navigate('/profile')} className="btn-luxury px-8">Về trang hồ sơ</button>
            </div>
        );
    }

    return (
        <div className="max-w-4xl mx-auto px-6 py-12">
            <div className="text-center mb-12">
                <ShieldCheck className="w-16 h-16 text-gold mx-auto mb-4" />
                <h1 className="text-4xl font-serif text-charcoal mb-2">Thẩm Định Danh Tính (eKYC)</h1>
                <p className="text-muted">Để tham gia đấu giá các hiện vật giá trị cao, vui lòng cung cấp thông tin định danh chính chủ.</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    {/* Mặt trước */}
                    <div className="space-y-4">
                        <label className="block text-[10px] tracking-widest uppercase text-muted font-bold">Mặt trước CCCD</label>
                        <div className="relative group border-2 border-dashed border-borderline rounded-lg overflow-hidden bg-[#F9F8F6] aspect-[1.6/1] flex flex-col items-center justify-center transition-all hover:border-gold">
                            {previews.front ? (
                                <img src={previews.front} alt="Front ID" className="w-full h-full object-cover" />
                            ) : (
                                <div className="text-center p-6">
                                    <Upload className="w-8 h-8 text-muted mx-auto mb-2" />
                                    <p className="text-xs text-muted">Chọn ảnh hoặc kéo thả vào đây</p>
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
                    <div className="space-y-4">
                        <label className="block text-[10px] tracking-widest uppercase text-muted font-bold">Mặt sau CCCD</label>
                        <div className="relative group border-2 border-dashed border-borderline rounded-lg overflow-hidden bg-[#F9F8F6] aspect-[1.6/1] flex flex-col items-center justify-center transition-all hover:border-gold">
                            {previews.back ? (
                                <img src={previews.back} alt="Back ID" className="w-full h-full object-cover" />
                            ) : (
                                <div className="text-center p-6">
                                    <Upload className="w-8 h-8 text-muted mx-auto mb-2" />
                                    <p className="text-xs text-muted">Chọn ảnh hoặc kéo thả vào đây</p>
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

                {error && (
                    <div className="bg-red-50 border border-red-200 p-4 rounded flex items-start gap-3">
                        <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
                        <p className="text-sm text-red-600">{error}</p>
                    </div>
                )}

                <div className="flex flex-col items-center gap-4 pt-8">
                    <button 
                        type="submit" 
                        disabled={loading}
                        className={`btn-luxury px-12 py-4 text-sm w-full md:w-auto ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                        {loading ? 'Đang xử lý phân tích...' : 'Bắt đầu Thẩm Định'}
                    </button>
                    <button 
                        type="button" 
                        onClick={() => navigate('/profile')}
                        className="text-[10px] uppercase tracking-widest text-muted hover:text-charcoal font-bold"
                    >
                        Để sau, tôi sẽ quay lại
                    </button>
                </div>
            </form>

            <div className="mt-16 bg-[#F9F8F6] border border-borderline p-8 rounded-lg">
                <h3 className="font-serif text-lg text-charcoal mb-4">Tại sao cần xác thực?</h3>
                <ul className="space-y-3 text-xs text-muted list-disc pl-5">
                    <li>Đảm bảo tính minh bạch và uy tín cho toàn bộ cộng đồng sưu tầm.</li>
                    <li>Kích hoạt quyền lợi tham gia các phiên đấu giá đặc biệt và giá trị cao.</li>
                    <li>Bảo vệ tài khoản và các giao dịch tài chính của bạn.</li>
                    <li>Chúng tôi sử dụng công nghệ FPT AI Vision để bảo mật và mã hóa thông tin của bạn.</li>
                </ul>
            </div>
        </div>
    );
}
