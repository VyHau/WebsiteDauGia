import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import client from '../api/client';

export default function Login() {
    const location = useLocation();
    const [isLogin, setIsLogin] = useState(true);
    const [formData, setFormData] = useState({ username: '', password: '', email: '', full_name: '', phone_number: '' });
    const [error, setError] = useState("");

    const handleChange = e => setFormData({...formData, [e.target.name]: e.target.value});

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError("");
        try {
             if (isLogin) {
                 const params = new URLSearchParams();
                 params.append('username', formData.username);
                 params.append('password', formData.password);
                 const res = await client.post('/auth/login', params, {
                      headers: {'Content-Type': 'application/x-www-form-urlencoded'}
                 });
                 localStorage.setItem('token', res.data.access_token);
                 let targetPath = '/profile';
                 try {
                     const meRes = await client.get('/auth/me', {
                         headers: { Authorization: `Bearer ${res.data.access_token}` }
                     });
                     if (meRes.data?.is_admin) {
                         const requestedFrom = location.state?.from?.pathname;
                         targetPath = requestedFrom && requestedFrom.startsWith('/admin')
                             ? requestedFrom
                             : '/admin';
                     }
                 } catch (_) {
                     targetPath = '/profile';
                 }
                 window.location.href = targetPath;
             } else {
                 await client.post('/auth/register', formData);
                 alert("Đăng ký thành công! Bạn có thể đăng nhập ngay.");
                 setIsLogin(true);
             }
        } catch(err) {
             setError(err.response?.data?.detail || "Có lỗi từ máy chủ");
        }
    };

    return (
        <div className="min-h-[85vh] flex items-center justify-center py-16 px-6 animate-fade-in">
            <div className="w-full max-w-md bg-white border border-borderline p-8 sm:p-10 rounded-sm shadow-luxury-lg relative overflow-hidden">
                 {/* Top gold bar */}
                 <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-gold-dark via-gold to-gold-dark"></div>

                 {/* Royal Monogram Emblem */}
                 <div className="w-12 h-12 rounded-sm bg-mahogany flex items-center justify-center text-gold font-serif font-bold text-2xl border border-gold/40 mx-auto mb-4 shadow-sm">
                     C
                 </div>

                 <h1 className="text-2xl sm:text-3xl font-serif text-charcoal mb-1 text-center font-bold">
                     {isLogin ? "Đăng Nhập Sàn Đấu Giá" : "Gia Nhập Cộng Đồng Sưu Tầm"}
                 </h1>
                 <p className="text-[10px] uppercase tracking-[0.25em] text-gold-dark mb-8 text-center font-bold">
                     The Curator Auction House
                 </p>

                 {error && (
                     <div className="bg-red-50 border border-red-200 text-red-700 p-3 mb-6 rounded-sm text-xs leading-relaxed">
                         {error}
                     </div>
                 )}

                 <form onSubmit={handleSubmit} className="space-y-4">
                     <div>
                         <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1.5">Tên tài khoản</label>
                         <input 
                             type="text" 
                             name="username" 
                             required 
                             placeholder="Nhập tên đăng nhập của bạn"
                             onChange={handleChange} 
                             className="input-luxury w-full" 
                         />
                     </div>
                     {!isLogin && (
                        <>
                             <div>
                                 <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1.5">Họ và tên</label>
                                 <input 
                                     type="text" 
                                     name="full_name" 
                                     required 
                                     placeholder="Ví dụ: Nguyễn Hoàng Anh"
                                     onChange={handleChange} 
                                     className="input-luxury w-full" 
                                 />
                             </div>
                             <div>
                                 <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1.5">Email liên hệ</label>
                                 <input 
                                     type="email" 
                                     name="email" 
                                     required 
                                     placeholder="curator@collector.vn"
                                     onChange={handleChange} 
                                     className="input-luxury w-full" 
                                 />
                             </div>
                             <div>
                                 <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1.5">Số điện thoại (Nhận OTP PIN)</label>
                                 <input 
                                     type="text" 
                                     name="phone_number" 
                                     required 
                                     placeholder="0912345678"
                                     onChange={handleChange} 
                                     className="input-luxury w-full font-mono" 
                                 />
                             </div>
                        </>
                     )}
                     <div>
                         <div className="flex items-center justify-between mb-1.5">
                             <label className="block text-[10px] uppercase font-bold tracking-widest text-muted">Mật khẩu bảo mật</label>
                             {isLogin && (
                                 <Link
                                     to="/forgot-password"
                                     className="text-[11px] font-semibold text-gold-dark hover:underline"
                                 >
                                     Quên mật khẩu?
                                 </Link>
                             )}
                         </div>
                         <input 
                             type="password" 
                             name="password" 
                             required 
                             placeholder="••••••••"
                             onChange={handleChange} 
                             className="input-luxury w-full font-mono" 
                         />
                     </div>

                     <button 
                         type="submit" 
                         className="w-full btn-luxury-dark py-3.5 mt-6 text-xs uppercase font-bold tracking-widest shadow-md hover:shadow-gold/20"
                     >
                          {isLogin ? "Xác Nhận & Đăng Nhập" : "Đăng Ký Quyền Hội Viên"}
                     </button>
                 </form>

                 <div className="mt-8 pt-6 border-t border-borderline text-center text-xs text-muted">
                      {isLogin ? "Bạn là nhà sưu tầm mới? " : "Đã có tài khoản thành viên? "}
                      <button 
                          onClick={() => setIsLogin(!isLogin)} 
                          className="text-gold-dark font-bold uppercase tracking-widest hover:underline ml-1"
                      >
                          {isLogin ? "Đăng ký ngay" : "Đăng nhập ngay"}
                      </button>
                 </div>
            </div>
        </div>
    );
}
