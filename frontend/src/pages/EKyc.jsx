import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import client from '../api/client';
import { ShieldCheck, Upload, AlertCircle, CheckCircle2 } from 'lucide-react';

const maxImageBytes = 10 * 1024 * 1024;

// Convert browser-readable camera formats to a JPEG the backend can decode.
async function prepareImage(file, side) {
    if (file.size > maxImageBytes) throw new Error(`Ảnh ${side} vượt quá 10 MB.`);
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const scale = Math.min(1, 3000 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        const context = canvas.getContext('2d');
        context.fillStyle = 'white';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.96));
        if (!jpeg) throw new Error();
        return jpeg;
    } catch {
        throw new Error(`Không mở được ảnh ${side} CCCD. Vui lòng chọn lại ảnh JPG hoặc PNG.`);
    } finally {
        URL.revokeObjectURL(url);
    }
}

function CardImage({ side, file, disabled, onChange }) {
    const [preview, setPreview] = useState(null);
    useEffect(() => {
        if (!file) return;
        const url = URL.createObjectURL(file);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    return (
        <label className="block space-y-3">
            <span className="block text-[10px] tracking-widest uppercase text-muted font-bold">{side} CCCD *</span>
            <span className="relative group border-2 border-dashed border-borderline hover:border-gold focus-within:border-gold rounded-sm overflow-hidden bg-white aspect-[1.6/1] flex flex-col items-center justify-center transition-all shadow-sm">
                {preview ? (
                    <img src={preview} alt="" className="w-full h-full object-contain" />
                ) : (
                    <span className="text-center p-6">
                        <span className="w-12 h-12 rounded-full bg-parchment flex items-center justify-center mx-auto mb-3 text-gold-dark group-hover:scale-110 transition-transform">
                            <Upload className="w-6 h-6" />
                        </span>
                        <span className="block text-xs text-charcoal font-semibold mb-1">Tải ảnh {side.toLowerCase()}</span>
                        <span className="block text-[10px] text-muted">JPG, PNG hoặc ảnh máy có thể mở · Tối đa 10 MB</span>
                    </span>
                )}
                <input type="file" accept="image/*" aria-label={`${side} CCCD`} disabled={disabled}
                    onChange={event => {
                        const next = event.target.files[0];
                        if (next) onChange(next);
                        event.target.value = '';
                    }}
                    className="absolute inset-0 opacity-0 cursor-pointer disabled:cursor-wait" />
            </span>
        </label>
    );
}

export default function EKyc() {
    const navigate = useNavigate();
    const { auctionDraft } = useOutletContext();
    const returnToPreviousPage = useCallback(() => {
        if (auctionDraft) navigate(-1);
        else navigate('/profile');
    }, [auctionDraft, navigate]);
    const [frontImage, setFrontImage] = useState(null);
    const [backImage, setBackImage] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [success, setSuccess] = useState(false);

    useEffect(() => {
        if (auctionDraft) window.scrollTo(0, 0);
    }, [auctionDraft, success]);

    useEffect(() => {
        if (!success) return;
        const timer = setTimeout(returnToPreviousPage, 3000);
        return () => clearTimeout(timer);
    }, [success, returnToPreviousPage]);

    const handleSubmit = async (event) => {
        event.preventDefault();
        if (loading) return;
        if (!frontImage || !backImage) {
            setError('Vui lòng chọn đủ ảnh mặt trước và mặt sau CCCD.');
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const data = new FormData();
            data.append('front_image', await prepareImage(frontImage, 'mặt trước'), 'front.jpg');
            data.append('back_image', await prepareImage(backImage, 'mặt sau'), 'back.jpg');
            await client.post('/ekyc/verify', data);
            setSuccess(true);
        } catch (err) {
            const detail = err.response?.data?.detail;
            if (!err.isAxiosError) setError(err.message);
            else if (typeof detail === 'string') setError(detail);
            else setError('Không thể xác thực lúc này. Vui lòng thử lại sau.');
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
                    {auctionDraft ? 'Đang quay lại phiên đấu giá bạn vừa tạo…' : 'Đang chuyển về hồ sơ cá nhân…'}
                </p>
                <button onClick={returnToPreviousPage} className="btn-luxury-gold px-8 py-3 text-xs">
                    {auctionDraft ? 'Tiếp tục tạo phiên' : 'Về Trang Hồ Sơ'}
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
                    Chụp rõ cả hai mặt CCCD, đủ bốn góc và không bị lóa. Hệ thống sẽ tự đọc số CCCD từ mã QR hoặc chữ trên mặt trước.
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <CardImage side="Mặt trước" file={frontImage} disabled={loading}
                        onChange={file => { setFrontImage(file); setError(null); }} />
                    <CardImage side="Mặt sau" file={backImage} disabled={loading}
                        onChange={file => { setBackImage(file); setError(null); }} />
                </div>

                {error && (
                    <div role="alert" className="bg-red-50 border border-red-200 p-4 rounded-sm flex items-start gap-3">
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
                        disabled={loading}
                        onClick={returnToPreviousPage}
                        className="border border-borderline text-charcoal hover:bg-white px-8 py-3 text-xs uppercase tracking-widest font-bold rounded-sm transition-colors w-full sm:w-auto"
                    >
                        {auctionDraft ? 'Quay lại phiên đang tạo' : 'Để sau, tôi sẽ quay lại'}
                    </button>
                </div>
            </form>

        </div>
    );
}
