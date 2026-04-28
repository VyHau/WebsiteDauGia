import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import client from '../api/client';

export default function Login() {
    const navigate = useNavigate();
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
                 // Kiểm tra nhanh Token
                 navigate('/profile');
                 // Load page để interceptors lấy token ngay lập tức
                 window.location.reload(); 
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
        <div className="min-h-[80vh] flex items-center justify-center py-12 px-6">
            <div className="w-full max-w-md bg-white border border-borderline p-8 shadow-sm">
                 <h1 className="text-3xl font-serif text-charcoal mb-2 text-center text-mahogany">
                     {isLogin ? "Đăng nhập" : "Gia nhập Cộng đồng"}
                 </h1>
                 <p className="text-xs uppercase tracking-widest text-muted mb-8 text-center">
                     The Curator
                 </p>

                 {error && <div className="bg-red-50 text-red-800 p-3 mb-6 flex text-sm">{error}</div>}

                 <form onSubmit={handleSubmit} className="space-y-4">
                     <div>
                         <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1">Tên tài khoản</label>
                         <input type="text" name="username" required onChange={handleChange} className="w-full border-b border-borderline py-2 px-0 focus:outline-none focus:border-mahogany transition-colors text-charcoal" />
                     </div>
                     {!isLogin && (
                        <>
                             <div>
                                 <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1">Họ và tên</label>
                                 <input type="text" name="full_name" required onChange={handleChange} className="w-full border-b border-borderline py-2 px-0 focus:outline-none focus:border-mahogany transition-colors text-charcoal" />
                             </div>
                             <div>
                                 <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1">Email</label>
                                 <input type="email" name="email" required onChange={handleChange} className="w-full border-b border-borderline py-2 px-0 focus:outline-none focus:border-mahogany transition-colors text-charcoal" />
                             </div>
                             <div>
                                 <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1">Số điện thoại</label>
                                 <input type="text" name="phone_number" required onChange={handleChange} className="w-full border-b border-borderline py-2 px-0 focus:outline-none focus:border-mahogany transition-colors text-charcoal" />
                             </div>
                        </>
                     )}
                     <div>
                         <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1">Mật khẩu</label>
                         <input type="password" name="password" required onChange={handleChange} className="w-full border-b border-borderline py-2 px-0 focus:outline-none focus:border-mahogany transition-colors text-charcoal" />
                     </div>

                     <button type="submit" className="w-full bg-mahogany text-white py-3 mt-6 text-xs uppercase font-bold tracking-widest hover:bg-mahogany-dark transition-colors">
                          {isLogin ? "Xác nhận & Đăng nhập" : "Đăng ký Thành Viên"}
                     </button>
                 </form>

                 <div className="mt-8 text-center text-xs text-muted">
                      {isLogin ? "Bạn là nhà sưu tầm mới? " : "Đã có quyền sinh hoạt? "}
                      <button onClick={() => setIsLogin(!isLogin)} className="text-gold font-bold uppercase tracking-widest hover:underline ml-1">
                          {isLogin ? "Đăng ký" : "Đăng nhập ngay"}
                      </button>
                 </div>
            </div>
        </div>
    )
}
