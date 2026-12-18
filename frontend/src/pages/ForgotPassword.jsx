import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import client from '../api/client';

const STEPS = [
    { key: 'email', label: 'Nhập Email' },
    { key: 'otp', label: 'Xác Thực OTP' },
    { key: 'reset', label: 'Mật Khẩu Mới' },
];

function formatSeconds(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function ForgotPassword() {
    const navigate = useNavigate();

    const [step, setStep] = useState('email'); // 'email' | 'otp' | 'reset' | 'done'
    const [email, setEmail] = useState('');
    const [otp, setOtp] = useState('');
    const [resetToken, setResetToken] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showNewPassword, setShowNewPassword] = useState(false);

    const [loading, setLoading] = useState(false);
    const [resending, setResending] = useState(false);
    const [error, setError] = useState('');
    const [successMsg, setSuccessMsg] = useState('');

    const [remainingAttempts, setRemainingAttempts] = useState(3);
    const [otpLocked, setOtpLocked] = useState(false);
    const [resendCooldown, setResendCooldown] = useState(0);
    const [otpExpiresIn, setOtpExpiresIn] = useState(0);

    useEffect(() => {
        if (resendCooldown <= 0 && otpExpiresIn <= 0) return;
        const timer = setInterval(() => {
            setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
            setOtpExpiresIn((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [resendCooldown > 0, otpExpiresIn > 0]);

    const handleRequestOtp = async (e) => {
        e.preventDefault();
        setError('');
        setSuccessMsg('');
        setLoading(true);
        try {
            const res = await client.post('/auth/forgot-password/request-otp', {
                email: email.trim(),
            });
            setEmail(res.data.email || email.trim());
            setOtp('');
            setRemainingAttempts(res.data.max_attempts ?? 3);
            setOtpLocked(false);
            setResendCooldown(res.data.cooldown_seconds ?? 30);
            setOtpExpiresIn(res.data.expires_in_seconds ?? 600);
            setSuccessMsg(res.data.message || 'Mã xác thực OTP đã được gửi tới email của bạn.');
            setStep('otp');
        } catch (err) {
            const data = err.response?.data;
            if (err.response?.status === 429 && data?.retry_after) {
                setResendCooldown(data.retry_after);
            }
            setError(data?.detail || 'Không thể gửi mã OTP. Vui lòng thử lại.');
        } finally {
            setLoading(false);
        }
    };

    const handleResendOtp = async () => {
        if (resendCooldown > 0 || resending) return;
        setError('');
        setSuccessMsg('');
        setResending(true);
        try {
            const res = await client.post('/auth/forgot-password/resend-otp', {
                email: email.trim(),
            });
            setOtp('');
            setRemainingAttempts(res.data.max_attempts ?? 3);
            setOtpLocked(false);
            setResendCooldown(res.data.cooldown_seconds ?? 30);
            setOtpExpiresIn(res.data.expires_in_seconds ?? 600);
            setSuccessMsg(res.data.message || 'Mã OTP mới đã được gửi lại tới email của bạn.');
        } catch (err) {
            const data = err.response?.data;
            if (err.response?.status === 429 && data?.retry_after) {
                setResendCooldown(data.retry_after);
            }
            setError(data?.detail || 'Không thể gửi lại mã OTP. Vui lòng thử lại.');
        } finally {
            setResending(false);
        }
    };

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        if (otpLocked || otp.length !== 6) return;
        setError('');
        setSuccessMsg('');
        setLoading(true);
        try {
            const res = await client.post('/auth/forgot-password/verify-otp', {
                email: email.trim(),
                otp: otp.trim(),
            });
            setResetToken(res.data.reset_token);
            setSuccessMsg(res.data.message || 'Xác thực OTP thành công!');
            setStep('reset');
        } catch (err) {
            const data = err.response?.data;
            if (typeof data?.remaining_attempts === 'number') {
                setRemainingAttempts(data.remaining_attempts);
            }
            if (data?.locked) {
                setOtpLocked(true);
            }
            setError(data?.detail || 'Mã OTP không chính xác. Vui lòng kiểm tra lại.');
        } finally {
            setLoading(false);
        }
    };

    const handleResetPassword = async (e) => {
        e.preventDefault();
        setError('');
        setSuccessMsg('');

        if (newPassword.length < 6) {
            setError('Mật khẩu mới phải có ít nhất 6 ký tự.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setError('Mật khẩu xác nhận không khớp.');
            return;
        }

        setLoading(true);
        try {
            const res = await client.post('/auth/forgot-password/reset', {
                email: email.trim(),
                reset_token: resetToken,
                new_password: newPassword,
            });
            setSuccessMsg(res.data.message || 'Đặt lại mật khẩu thành công!');
            setStep('done');
        } catch (err) {
            setError(err.response?.data?.detail || 'Không thể đặt lại mật khẩu. Vui lòng thử lại.');
        } finally {
            setLoading(false);
        }
    };

    const currentStepIndex = step === 'done' ? 3 : STEPS.findIndex((s) => s.key === step);

    return (
        <div className="min-h-[85vh] flex items-center justify-center py-16 px-6 animate-fade-in">
            <div className="w-full max-w-md bg-white border border-borderline p-8 sm:p-10 rounded-sm shadow-luxury-lg relative overflow-hidden">
                <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-gold-dark via-gold to-gold-dark"></div>

                <div className="w-12 h-12 rounded-sm bg-mahogany flex items-center justify-center text-gold font-serif font-bold text-2xl border border-gold/40 mx-auto mb-4 shadow-sm">
                    C
                </div>

                <h1 className="text-2xl sm:text-3xl font-serif text-charcoal mb-1 text-center font-bold">
                    Khôi Phục Mật Khẩu
                </h1>
                <p className="text-[10px] uppercase tracking-[0.25em] text-gold-dark mb-6 text-center font-bold">
                    The Curator Auction House
                </p>

                {/* Step Progress Indicator */}
                {step !== 'done' && (
                    <div className="grid grid-cols-3 gap-2 mb-7">
                        {STEPS.map((item, idx) => {
                            const isActive = idx === currentStepIndex;
                            const isDone = idx < currentStepIndex;
                            return (
                                <div key={item.key} className="text-center">
                                    <div
                                        className={`h-1 rounded-full mb-1.5 transition-colors ${
                                            isDone
                                                ? 'bg-emerald-600'
                                                : isActive
                                                  ? 'bg-gold'
                                                  : 'bg-borderline'
                                        }`}
                                    />
                                    <span
                                        className={`text-[10px] uppercase tracking-wider font-bold ${
                                            isDone
                                                ? 'text-emerald-700'
                                                : isActive
                                                  ? 'text-charcoal'
                                                  : 'text-muted/70'
                                        }`}
                                    >
                                        {idx + 1}. {item.label}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                )}

                {error && (
                    <div className="bg-red-50 border border-red-200 text-red-700 p-3 mb-5 rounded-sm text-xs leading-relaxed">
                        {error}
                    </div>
                )}

                {successMsg && step !== 'done' && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 mb-5 rounded-sm text-xs leading-relaxed">
                        {successMsg}
                    </div>
                )}

                {/* STEP 1: Enter Registered Email */}
                {step === 'email' && (
                    <form onSubmit={handleRequestOtp} className="space-y-4">
                        <p className="text-xs text-muted leading-relaxed">
                            Nhập địa chỉ email bạn đã dùng khi đăng ký tài khoản. Hệ thống sẽ gửi mã xác thực OTP gồm 6 chữ số tới hộp thư của bạn.
                        </p>
                        <div>
                            <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1.5">
                                Email đã đăng ký
                            </label>
                            <div className="relative">
                                <Mail className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="curator@collector.vn"
                                    className="input-luxury w-full pl-10"
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full btn-luxury-dark py-3.5 mt-4 text-xs uppercase font-bold tracking-widest disabled:opacity-60"
                        >
                            {loading ? 'Đang gửi mã OTP...' : 'Gửi Mã Xác Thực OTP'}
                        </button>
                    </form>
                )}

                {/* STEP 2: Verify OTP (max 3 attempts + Resend OTP) */}
                {step === 'otp' && (
                    <form onSubmit={handleVerifyOtp} className="space-y-4">
                        <div className="bg-parchment border border-borderline p-3.5 rounded-sm text-xs space-y-1.5">
                            <p className="text-charcoal">
                                Mã OTP đã được gửi tới: <strong className="font-semibold">{email}</strong>
                            </p>
                            <div className="flex items-center justify-between text-[11px] pt-1">
                                <span className="text-muted">
                                    Hiệu lực:{' '}
                                    <strong className="font-mono text-charcoal">
                                        {otpExpiresIn > 0 ? formatSeconds(otpExpiresIn) : 'Hết hạn'}
                                    </strong>
                                </span>
                                <span
                                    className={`font-bold ${
                                        otpLocked || remainingAttempts === 0
                                            ? 'text-red-600'
                                            : remainingAttempts === 1
                                              ? 'text-amber-700'
                                              : 'text-emerald-700'
                                    }`}
                                >
                                    Còn {remainingAttempts}/3 lần nhập
                                </span>
                            </div>
                        </div>

                        <div>
                            <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1.5">
                                Mã xác thực OTP (6 chữ số)
                            </label>
                            <div className="relative">
                                <ShieldCheck className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={6}
                                    required
                                    disabled={otpLocked}
                                    value={otp}
                                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                    placeholder="000000"
                                    className="input-luxury w-full pl-10 font-mono text-center text-lg tracking-[0.45em] font-bold disabled:bg-stone-100 disabled:text-muted"
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={loading || otpLocked || otp.length !== 6}
                            className="w-full btn-luxury-dark py-3.5 text-xs uppercase font-bold tracking-widest disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {loading ? 'Đang xác thực...' : 'Xác Thực Mã OTP'}
                        </button>

                        <div className="flex items-center justify-between pt-2 gap-3">
                            <button
                                type="button"
                                onClick={handleResendOtp}
                                disabled={resendCooldown > 0 || resending}
                                className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-sm text-[11px] font-bold uppercase tracking-wider border transition-all ${
                                    otpLocked && resendCooldown === 0
                                        ? 'border-gold bg-gold/15 text-mahogany hover:bg-gold/25'
                                        : 'border-borderline text-charcoal hover:border-gold hover:text-gold-dark'
                                } disabled:opacity-50 disabled:cursor-not-allowed`}
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                                {resending
                                    ? 'Đang gửi lại...'
                                    : resendCooldown > 0
                                      ? `Gửi lại mã OTP (${resendCooldown}s)`
                                      : 'Gửi lại mã OTP'}
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setStep('email');
                                    setError('');
                                    setSuccessMsg('');
                                }}
                                className="py-2.5 px-3 text-[11px] text-muted hover:text-charcoal font-semibold underline"
                            >
                                Đổi email
                            </button>
                        </div>
                    </form>
                )}

                {/* STEP 3: Enter New Password */}
                {step === 'reset' && (
                    <form onSubmit={handleResetPassword} className="space-y-4">
                        <div>
                            <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1.5">
                                Mật khẩu mới (tối thiểu 6 ký tự)
                            </label>
                            <div className="relative">
                                <KeyRound className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type={showNewPassword ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    maxLength={72}
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    placeholder="••••••••"
                                    className="input-luxury w-full pl-10 pr-10 font-mono"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowNewPassword((prev) => !prev)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-charcoal"
                                    aria-label={showNewPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                                >
                                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-[10px] uppercase font-bold tracking-widest text-muted mb-1.5">
                                Xác nhận mật khẩu mới
                            </label>
                            <input
                                type={showNewPassword ? 'text' : 'password'}
                                required
                                minLength={6}
                                maxLength={72}
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                placeholder="••••••••"
                                className="input-luxury w-full font-mono"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full btn-luxury-dark py-3.5 mt-4 text-xs uppercase font-bold tracking-widest disabled:opacity-60"
                        >
                            {loading ? 'Đang cập nhật...' : 'Xác Nhận Đổi Mật Khẩu'}
                        </button>
                    </form>
                )}

                {/* DONE */}
                {step === 'done' && (
                    <div className="text-center space-y-5 py-2">
                        <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                        <p className="text-sm text-charcoal leading-relaxed">
                            {successMsg || 'Mật khẩu của bạn đã được cập nhật thành công.'}
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate('/login')}
                            className="w-full btn-luxury-dark py-3.5 text-xs uppercase font-bold tracking-widest"
                        >
                            Đăng Nhập Ngay
                        </button>
                    </div>
                )}

                <div className="mt-8 pt-6 border-t border-borderline text-center text-xs text-muted">
                    <Link
                        to="/login"
                        className="inline-flex items-center gap-1.5 text-gold-dark font-bold uppercase tracking-widest hover:underline"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Quay lại Đăng Nhập
                    </Link>
                </div>
            </div>
        </div>
    );
}
