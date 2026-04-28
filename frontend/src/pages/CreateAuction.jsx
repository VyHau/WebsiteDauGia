import { useState, useEffect } from 'react';
import { Camera, Video, Plus, Info } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import client from '../api/client';

export default function CreateAuction() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const relistId = searchParams.get('relist_id');
    const [categories, setCategories] = useState([]);
    const [formData, setFormData] = useState({
        name: '', description: '', origin: '', category_id: '',
        condition: 'NEW', start_price: 5000, step_price: 200, deposit_amount: 500,
        start_time: new Date().toISOString().slice(0, 16),
        end_time: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16)
    });
    const [mainImage, setMainImage] = useState(null);
    const [additionalImages, setAdditionalImages] = useState([]);
    const [oldImages, setOldImages] = useState([]); // Chứa các URL ảnh từ phiên cũ
    
    useEffect(() => {
        client.get('/auctions/categories').then(res => setCategories(res.data)).catch(console.error);

        if (relistId) {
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
    }, [relistId]);

    const handleChange = (e) => setFormData({...formData, [e.target.name]: e.target.value});

    const handleMainImage = (e) => {
        if(e.target.files && e.target.files[0]) {
            setMainImage(e.target.files[0]);
        }
    };

    const handleAdditionalImages = (e) => {
        if(e.target.files) {
            setAdditionalImages([...additionalImages, ...Array.from(e.target.files)]);
        }
    };

    const removeAdditionalImage = (index) => {
        setAdditionalImages(additionalImages.filter((_, i) => i !== index));
    };

    const handleSubmit = async () => {
        // Kiểm tra xem có ảnh không (chấp nhận ảnh cũ nếu đang relist)
        const hasMainImage = mainImage || oldImages.some(i => i.is_cover);
        if (!hasMainImage) {
            alert("Vui lòng tải lên ảnh chính cho vật phẩm");
            return;
        }

        try {
             const data = new FormData();
             Object.keys(formData).forEach(key => {
                 data.append(key, formData[key]);
             });
             
             if (relistId) {
                 data.append("relist_id", relistId);
             }

             // Ảnh chính gửi đầu tiên để backend nhận làm cover
             if (mainImage) {
                 data.append("files", mainImage);
             }
             additionalImages.forEach(img => data.append("files", img));

             const res = await client.post('/auctions/create-auction', data, {
                 headers: { 'Content-Type': 'multipart/form-data' }
             });
             alert("Lên sàn thành công!");
             navigate(`/auctions/${res.data.auction_id}`);
        } catch (error) {
             console.error("Lỗi tạo phiên:", error);
             let msg = "Lỗi tạo phiên";
             const detail = error.response?.data?.detail;
             
             if (typeof detail === 'string') {
                 msg = detail;
             } else if (Array.isArray(detail)) {
                 msg = detail.map(err => `${err.loc.join('.')}: ${err.msg}`).join('\n');
             } else if (detail && typeof detail === 'object') {
                 msg = JSON.stringify(detail);
             }
             alert(msg);
        }
    };

    return (
        <div className="max-w-7xl mx-auto px-6 py-12">
             <div className="mb-12">
                  <h1 className="text-4xl md:text-5xl font-serif mb-4 text-charcoal">Thiết lập Niêm yết Đấu giá</h1>
                  <p className="text-muted text-sm max-w-3xl leading-relaxed">Đưa những vật phẩm di sản của bạn đến với mạng lưới nhà sưu tập cao cấp toàn cầu qua quy trình thẩm định chuyên nghiệp.</p>
             </div>
             
             <div className="flex flex-col lg:flex-row gap-16">
                  {/* Form Cột Trái */}
                  <div className="w-full lg:w-2/3 space-y-16">
                       <section>
                           <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-8">1. Hình ảnh & Video</h3>
                           <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                {/* Ảnh chính */}
                                <div className="md:col-span-1">
                                     <label className="block text-[10px] tracking-widest uppercase text-muted mb-4 font-bold">Ảnh bìa niêm yết *</label>
                                     <div className="aspect-square bg-[#F4F1ED] border-2 border-dashed border-borderline flex flex-col items-center justify-center text-muted relative hover:bg-[#EAE6E1] transition-colors cursor-pointer overflow-hidden group">
                                         {mainImage ? (
                                             <img src={URL.createObjectURL(mainImage)} className="w-full h-full object-cover" />
                                         ) : oldImages.find(i => i.is_cover) ? (
                                             <img src={oldImages.find(i => i.is_cover).url} className="w-full h-full object-cover" />
                                         ) : (
                                             <>
                                                 <Camera className="w-8 h-8 mb-2" />
                                                 <span className="text-[10px] tracking-widest uppercase font-bold text-charcoal">Tải lên ảnh chính</span>
                                             </>
                                         )}
                                         <input type="file" accept="image/*" onChange={handleMainImage} className="absolute inset-0 opacity-0 cursor-pointer" />
                                     </div>
                                </div>

                                {/* Ảnh chi tiết */}
                                <div className="md:col-span-2">
                                     <label className="block text-[10px] tracking-widest uppercase text-muted mb-4 font-bold">Bộ sưu tập ảnh chi tiết ({additionalImages.length + (additionalImages.length === 0 ? oldImages.filter(i => !i.is_cover).length : 0)})</label>
                                     <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                                         {/* Ảnh cũ (từ server) - Chỉ hiện nếu chưa chọn ảnh mới */}
                                         {additionalImages.length === 0 && oldImages.filter(i => !i.is_cover).map((img, idx) => (
                                             <div key={`old-${idx}`} className="aspect-square bg-white border border-borderline relative group overflow-hidden">
                                                 <img src={img.url} className="w-full h-full object-cover opacity-80" />
                                                 <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                     <span className="text-[8px] text-white uppercase font-bold tracking-widest">Ảnh cũ</span>
                                                 </div>
                                             </div>
                                         ))}

                                         {/* Ảnh mới (đã chọn) */}
                                         {additionalImages.map((img, idx) => (
                                             <div key={`new-${idx}`} className="aspect-square bg-white border border-borderline relative group overflow-hidden">
                                                 <img src={URL.createObjectURL(img)} className="w-full h-full object-cover" />
                                                 <button 
                                                     onClick={() => removeAdditionalImage(idx)}
                                                     className="absolute top-1 right-1 bg-mahogany text-white rounded-full p-1 shadow-lg"
                                                 >
                                                     <Plus className="w-3 h-3 rotate-45" />
                                                 </button>
                                             </div>
                                         ))}
                                         
                                         {/* Nút thêm ảnh */}
                                         <div className="aspect-square bg-[#F4F1ED] border-2 border-dashed border-borderline flex flex-col items-center justify-center text-muted relative hover:bg-[#EAE6E1] transition-colors cursor-pointer">
                                             <Plus className="w-6 h-6 mb-1" />
                                             <span className="text-[9px] tracking-widest uppercase font-bold text-charcoal text-center px-2">Thêm ảnh</span>
                                             <input type="file" multiple accept="image/*" onChange={handleAdditionalImages} className="absolute inset-0 opacity-0 cursor-pointer" />
                                         </div>
                                         
                                         {/* Placeholder Video (Static for now) */}
                                         <div className="aspect-square bg-[#F4F1ED] border border-borderline flex flex-col items-center justify-center text-muted opacity-50 grayscale cursor-not-allowed">
                                             <Video className="w-6 h-6 mb-1" />
                                             <span className="text-[9px] tracking-widest uppercase text-center px-2">Video 360 (Sắp có)</span>
                                         </div>
                                     </div>
                                </div>
                           </div>
                       </section>

                       {/* Section 2 */}
                       <section>
                           <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-8">2. Thông tin cơ bản</h3>
                           <div className="space-y-6">
                               <div>
                                   <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Tên vật phẩm di sản</label>
                                   <input type="text" name="name" value={formData.name} onChange={handleChange} className="input-luxury w-full bg-white" placeholder="Ví dụ: Bình gốm thời Minh, Thế kỷ 15" />
                               </div>
                               <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                   <div>
                                       <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Giá khởi điểm (VNĐ)</label>
                                       <input type="number" name="start_price" value={formData.start_price} onChange={handleChange} className="input-luxury w-full bg-white" />
                                   </div>
                                   <div>
                                       <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Bước giá tối thiểu (VNĐ)</label>
                                       <input type="number" name="step_price" value={formData.step_price} onChange={handleChange} className="input-luxury w-full bg-white" />
                                   </div>
                               </div>
                               <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                   <div>
                                       <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Thời gian bắt đầu</label>
                                       <input type="datetime-local" name="start_time" value={formData.start_time} onChange={handleChange} className="input-luxury w-full bg-white text-charcoal" />
                                   </div>
                                   <div>
                                       <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Thời gian kết thúc</label>
                                       <input type="datetime-local" name="end_time" value={formData.end_time} onChange={handleChange} className="input-luxury w-full bg-white text-charcoal" />
                                   </div>
                               </div>
                           </div>
                       </section>

                       {/* Section 3 */}
                       <section>
                           <h3 className="font-serif text-xl border-b border-borderline pb-4 mb-8">3. Mô tả chi tiết</h3>
                            <div className="space-y-6">
                                <div>
                                    <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Câu chuyện & Ý nghĩa vật phẩm</label>
                                    <textarea name="description" value={formData.description} onChange={handleChange} className="w-full bg-[#EFEBE4]/50 border-none px-4 py-4 text-sm focus:outline-none focus:ring-1 focus:ring-borderline min-h-32 text-charcoal" placeholder="Kể về lịch sử, những người chủ sở hữu trước đây..."></textarea>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Nguồn gốc xuất xứ</label>
                                        <input type="text" name="origin" value={formData.origin} onChange={handleChange} className="input-luxury w-full bg-white" placeholder="Gia tộc Nguyễn, Huế, Việt Nam" />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Danh mục</label>
                                        <select name="category_id" value={formData.category_id} onChange={handleChange} className="input-luxury w-full bg-white text-charcoal">
                                            <option value="">Chọn danh mục...</option>
                                            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                        </select>
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-[10px] tracking-widest uppercase text-muted mb-2 font-bold">Tình trạng vật phẩm</label>
                                        <select name="condition" value={formData.condition} onChange={handleChange} className="input-luxury w-full bg-white text-charcoal">
                                            <option value="NEW">Mới / Hoàn hảo</option>
                                            <option value="USED">Đã qua sử dụng / Có vết thời gian</option>
                                        </select>
                                    </div>
                                </div>
                            </div>
                       </section>
                  </div>

                  {/* Cột Phải - Box dính */}
                  <div className="w-full lg:w-1/3">
                       <div className="sticky top-28 space-y-6">
                            <div className="bg-[#3B2B20] text-parchment p-8">
                                <h4 className="flex items-center gap-2 font-serif text-xl mb-6 text-gold"><Info className="w-5 h-5"/> Lời khuyên từ giám tuyển</h4>
                                <ul className="space-y-4 text-[13px] leading-loose text-[#D4CFC9] list-disc list-outside pl-4">
                                    <li>Ảnh bìa nên là ảnh chụp chính diện vật phẩm trên nền trung tính (vải nhung tối hoặc màu parchment).</li>
                                    <li>Mô tả nguồn gốc rõ ràng giúp tăng tỷ lệ đấu giá thành công lên tới 45%.</li>
                                    <li>Hãy cung cấp các giấy tờ chứng thực hoặc chứng nhận kiểm định nếu có.</li>
                                </ul>
                                
                                <div className="mt-12 space-y-4">
                                    <button onClick={handleSubmit} className="w-full bg-gold text-mahogany-dark py-3 text-xs tracking-widest uppercase font-bold hover:bg-gold-muted transition-colors">Đăng ký đấu giá</button>
                                    <button className="w-full border border-borderline/30 py-3 text-xs tracking-widest uppercase text-parchment hover:bg-white/10 transition-colors">Lưu bản nháp</button>
                                </div>
                            </div>
                       </div>
                  </div>
             </div>
        </div>
    );
}
