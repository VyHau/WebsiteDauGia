import { useState, useEffect } from 'react';
import { Camera, Video, Plus, Info } from 'lucide-react';
import { useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import AuctionNotice from '../components/AuctionNotice';
import client from '../api/client';

function localDateTime(date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function ImagePreview({ file }) {
    const [url, setUrl] = useState(null);
    useEffect(() => {
        const preview = URL.createObjectURL(file);
        setUrl(preview);
        return () => URL.revokeObjectURL(preview);
    }, [file]);
    return <img src={url} alt={file.name} className="w-full h-full object-cover" />;
}

export default function CreateAuction() {
    const navigate = useNavigate();
    const location = useLocation();
    const { auctionDraft, setAuctionDraft, verificationStatus } = useOutletContext();
    const [draft] = useState(() => auctionDraft?.key === location.key ? auctionDraft : null);
    const [notice, setNotice] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [searchParams] = useSearchParams();
    const relistId = searchParams.get('relist_id');
    const [categories, setCategories] = useState([]);
    const [formData, setFormData] = useState(() => draft?.formData ?? {
        name: '', description: '', origin: '', category_id: '',
        condition: 'NEW', start_price: 5000, step_price: 200, deposit_amount: 500,
        start_time: localDateTime(new Date()),
        end_time: localDateTime(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
    });
    const [mainImage, setMainImage] = useState(draft?.mainImage ?? null);
    const [additionalImages, setAdditionalImages] = useState(draft?.additionalImages ?? []);
    const [oldImages, setOldImages] = useState(draft?.oldImages ?? []);

    useEffect(() => {
        client.get('/auctions/categories').then(res => setCategories(res.data)).catch(console.error);

        if (relistId && relistId !== draft?.relistId) {
            client.get(`/auctions/${relistId}`).then(res => {
                const auc = res.data;
                setFormData(prev => ({
                    ...prev,
                    name: auc.product_name,
                    description: auc.description,
                    origin: auc.origin,
                    category_id: auc.category_id,
                    condition: auc.condition || 'NEW',
                    start_price: auc.start_price,
                    step_price: auc.step_price,
                    deposit_amount: auc.deposit_amount
                }));
                if (auc.images) {
                    setOldImages(auc.images);
                }
            }).catch(console.error);
        }
    }, [relistId, draft]);

    const startVerification = () => {
        setAuctionDraft({ key: location.key, relistId, formData, mainImage, additionalImages, oldImages });
        navigate('/ekyc');
    };

    const closeNotice = () => {
        if (notice.kind === 'success') navigate('/my-auctions', { replace: true });
        else setNotice(null);
    };

    const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

    const handleMainImage = (e) => {
        if (e.target.files && e.target.files[0]) {
            setMainImage(e.target.files[0]);
        }
    };

    const handleAdditionalImages = (e) => {
        if (e.target.files) {
            setAdditionalImages([...additionalImages, ...Array.from(e.target.files)]);
        }
    };

    const removeAdditionalImage = (index) => {
        setAdditionalImages(additionalImages.filter((_, i) => i !== index));
    };

    const handleSubmit = async () => {
        if (submitting) return;
        if (verificationStatus && verificationStatus !== 'VERIFIED') {
            setNotice({ kind: 'verification' });
            return;
        }

        // Kiểm tra xem có ảnh không (chấp nhận ảnh cũ nếu đang relist)
        const hasMainImage = mainImage || oldImages.some(i => i.is_cover);
        if (!hasMainImage) {
            setNotice({ kind: 'error', message: 'Vui lòng tải lên ảnh bìa cho vật phẩm.' });
            return;
        }

        if (!formData.name?.trim()) {
            setNotice({ kind: 'error', message: 'Vui lòng nhập tên vật phẩm.' });
            return;
        }

        if (!formData.category_id) {
            setNotice({ kind: 'error', message: 'Vui lòng chọn danh mục sản phẩm.' });
            return;
        }

        setSubmitting(true);
        try {
            const data = new FormData();
            Object.keys(formData).forEach(key => {
                data.append(key, formData[key]);
            });

            if (relistId) {
                data.append("relist_id", relistId);
                data.append("reuse_cover", String(!mainImage));
                data.append("reuse_details", String(additionalImages.length === 0));
            }

            // Ảnh chính gửi đầu tiên để backend nhận làm cover
            if (mainImage) {
                data.append("files", mainImage);
            }
            additionalImages.forEach(img => data.append("files", img));

            await client.post('/auctions/create-auction', data, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            setNotice({ kind: 'success' });
        } catch (error) {
            let msg = 'Không thể gửi phiên đấu giá. Vui lòng thử lại.';
            const detail = error.response?.data?.detail;

            if (error.response?.status === 403 && typeof detail === 'string' && /CCCD/i.test(detail)) {
                setNotice({ kind: 'verification' });
                return;
            }
            if (typeof detail === 'string') {
                msg = detail;
            } else if (Array.isArray(detail)) {
                msg = detail.map(err => err.msg).filter(Boolean).join('\n') || msg;
            }
            setNotice({ kind: 'error', message: msg });
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 animate-fade-in">
            {notice && <AuctionNotice notice={notice} onClose={closeNotice} onVerify={startVerification} />}
            <div className="mb-12 border-b border-borderline pb-8">
                <div className="inline-flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-gold-dark font-bold mb-2">
                    Ký Gửi & Thẩm Định
                </div>
                <h1 className="text-3xl md:text-5xl font-serif mb-3 text-charcoal font-bold">Thiết Lập Niêm Yết Đấu Giá</h1>
                <p className="text-muted text-xs sm:text-sm max-w-3xl leading-relaxed font-light">
                    Đưa những vật phẩm di sản của bạn đến với mạng lưới nhà sưu tầm cao cấp toàn cầu qua quy trình thẩm định chuyên nghiệp và hợp đồng ký quỹ Escrow minh bạch.
                </p>
            </div>

            <div className="flex flex-col lg:flex-row gap-12">
                {/* Form Cột Trái */}
                <div className="w-full lg:w-2/3 space-y-10">
                    <section className="bg-white border border-borderline p-8 rounded-sm shadow-luxury">
                        <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6 text-charcoal font-bold flex items-center gap-2">
                            <Camera className="w-5 h-5 text-gold-dark" />
                            <span>1. Hình Ảnh & Video Hiện Vật</span>
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                            {/* Ảnh chính */}
                            <div className="md:col-span-1">
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-3 font-bold">Ảnh bìa niêm yết *</label>
                                <div className="aspect-square bg-[#FAF7F2] border-2 border-dashed border-borderline hover:border-gold flex flex-col items-center justify-center text-muted relative transition-colors cursor-pointer overflow-hidden rounded-sm group">
                                    {mainImage ? (
                                        <ImagePreview file={mainImage} />
                                    ) : oldImages.find(i => i.is_cover) ? (
                                        <img src={oldImages.find(i => i.is_cover).url} className="w-full h-full object-cover" />
                                    ) : (
                                        <>
                                            <Camera className="w-8 h-8 mb-2 text-gold-dark group-hover:scale-110 transition-transform" />
                                            <span className="text-[10px] tracking-widest uppercase font-bold text-charcoal">Tải lên ảnh chính</span>
                                        </>
                                    )}
                                    <input type="file" aria-label="Ảnh bìa niêm yết" accept="image/*" onChange={handleMainImage} className="absolute inset-0 opacity-0 cursor-pointer" />
                                </div>
                            </div>

                            {/* Ảnh chi tiết */}
                            <div className="md:col-span-2">
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-3 font-bold">Bộ sưu tập ảnh chi tiết ({additionalImages.length + (additionalImages.length === 0 ? oldImages.filter(i => !i.is_cover).length : 0)})</label>
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                                    {/* Ảnh cũ (từ server) */}
                                    {additionalImages.length === 0 && oldImages.filter(i => !i.is_cover).map((img, idx) => (
                                        <div key={`old-${idx}`} className="aspect-square bg-white border border-borderline rounded-sm relative group overflow-hidden">
                                            <img src={img.url} className="w-full h-full object-cover opacity-85" />
                                            <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                <span className="text-[8px] text-white uppercase font-bold tracking-widest">Ảnh cũ</span>
                                            </div>
                                        </div>
                                    ))}

                                    {/* Ảnh mới */}
                                    {additionalImages.map((img, idx) => (
                                        <div key={`new-${idx}`} className="aspect-square bg-white border border-borderline rounded-sm relative group overflow-hidden">
                                            <ImagePreview file={img} />
                                            <button
                                                onClick={() => removeAdditionalImage(idx)}
                                                className="absolute top-1 right-1 bg-seal text-white rounded-full p-1 shadow-md hover:bg-red-700"
                                            >
                                                <Plus className="w-3 h-3 rotate-45" />
                                            </button>
                                        </div>
                                    ))}

                                    {/* Nút thêm ảnh */}
                                    <div className="aspect-square bg-[#FAF7F2] border-2 border-dashed border-borderline hover:border-gold flex flex-col items-center justify-center text-muted relative transition-colors cursor-pointer rounded-sm">
                                        <Plus className="w-5 h-5 mb-1 text-gold-dark" />
                                        <span className="text-[9px] tracking-widest uppercase font-bold text-charcoal text-center px-1">Thêm ảnh</span>
                                        <input type="file" multiple accept="image/*" onChange={handleAdditionalImages} className="absolute inset-0 opacity-0 cursor-pointer" />
                                    </div>

                                    {/* Placeholder Video */}
                                    <div className="aspect-square bg-[#FAF7F2] border border-borderline flex flex-col items-center justify-center text-muted opacity-50 grayscale cursor-not-allowed rounded-sm">
                                        <Video className="w-5 h-5 mb-1" />
                                        <span className="text-[8px] tracking-widest uppercase text-center px-1">Video 360 (Sắp có)</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* Section 2 */}
                    <section className="bg-white border border-borderline p-8 rounded-sm shadow-luxury">
                        <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6 text-charcoal font-bold">2. Thông Tin Cơ Bản & Định Giá</h3>
                        <div className="space-y-6">
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Tên vật phẩm di sản</label>
                                <input type="text" name="name" value={formData.name} onChange={handleChange} className="input-luxury w-full font-serif text-base" placeholder="Ví dụ: Bình gốm hoa lam thời Lê Sơ, Thế kỷ 15" />
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Giá khởi điểm (VNĐ)</label>
                                    <input type="number" name="start_price" value={formData.start_price} onChange={handleChange} className="input-luxury w-full font-mono font-bold" />
                                </div>
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Bước giá tối thiểu (VNĐ)</label>
                                    <input type="number" name="step_price" value={formData.step_price} onChange={handleChange} className="input-luxury w-full font-mono font-bold" />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Thời gian bắt đầu phiên</label>
                                    <input type="datetime-local" name="start_time" value={formData.start_time} onChange={handleChange} className="input-luxury w-full text-charcoal font-mono" />
                                </div>
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Thời gian kết thúc phiên</label>
                                    <input type="datetime-local" name="end_time" value={formData.end_time} onChange={handleChange} className="input-luxury w-full text-charcoal font-mono" />
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* Section 3 */}
                    <section className="bg-white border border-borderline p-8 rounded-sm shadow-luxury">
                        <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-6 text-charcoal font-bold">3. Mô Tả Chi Tiết & Xuất Xứ</h3>
                        <div className="space-y-6">
                            <div>
                                <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Câu chuyện & Ý nghĩa vật phẩm</label>
                                <textarea name="description" value={formData.description} onChange={handleChange} className="input-luxury w-full min-h-32 resize-none" placeholder="Kể về lịch sử, nguồn gốc dòng tộc, những đời chủ nhân sở hữu trước đây..."></textarea>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Nguồn gốc xuất xứ</label>
                                    <input type="text" name="origin" value={formData.origin} onChange={handleChange} className="input-luxury w-full" placeholder="Ví dụ: Cung đình Huế, Việt Nam" />
                                </div>
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Danh mục phân loại</label>
                                    <select name="category_id" value={formData.category_id} onChange={handleChange} className="input-luxury w-full text-charcoal">
                                        <option value="">Chọn danh mục...</option>
                                        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Tình trạng vật phẩm</label>
                                    <select name="condition" value={formData.condition} onChange={handleChange} className="input-luxury w-full text-charcoal">
                                        <option value="NEW">Mới / Nguyên bản hoàn hảo</option>
                                        <option value="USED">Đã qua lưu truyền / Có vết thời gian tự nhiên</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                    </section>
                </div>

                {/* Cột Phải - Box dính Lời khuyên */}
                <div className="w-full lg:w-1/3">
                    <div className="sticky top-28 space-y-6">
                        <div className="bg-gradient-to-b from-mahogany-deep to-[#2A1E16] text-parchment p-8 rounded-sm border border-gold/40 shadow-luxury">
                            <h4 className="flex items-center gap-2 font-serif text-xl mb-5 text-gold font-bold">
                                <Info className="w-5 h-5 text-gold" /> Lời Khuyên Giám Tuyển
                            </h4>
                            <ul className="space-y-4 text-xs leading-relaxed text-[#D4CFC9] list-disc list-outside pl-4 font-light">
                                <li>Ảnh bìa nên là ảnh chụp chính diện vật phẩm trên nền trung tính (màu kem sứ hoặc nền nhung trầm).</li>
                                <li>Mô tả xuất xứ minh bạch giúp tăng tỷ lệ đấu giá thành công lên đến 45%.</li>
                                <li>Đính kèm tư liệu ảnh chụp chi tiết cốt gốm và dấu triện đáy nếu có.</li>
                            </ul>

                            <div className="mt-10 space-y-3">
                                <button disabled={submitting} onClick={handleSubmit} className="btn-luxury-gold w-full py-3.5 text-xs font-bold disabled:opacity-60">
                                    {submitting ? 'Đang gửi…' : 'Đăng Ký Đấu Giá'}
                                </button>
                                <button type="button" onClick={() => navigate('/profile')} className="w-full border border-white/20 py-3 text-xs tracking-widest uppercase text-parchment hover:bg-white/10 transition-colors rounded-sm font-semibold">
                                    Quay Về Hồ Sơ
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
