import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../contexts/NguCanhXacThuc';
import logoQK from '../../assets/qkshop_logo.png';

export default function TrangDangNhap() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username || !password) {
      setError('Vui lòng nhập tên đăng nhập và mật khẩu');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await login({ username, password });
      navigate('/');
    } catch (err) {
      setError(err?.userMessage || err?.message || 'Sai tên đăng nhập hoặc mật khẩu');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="d-flex align-items-center justify-content-center" style={{ minHeight: '100vh', background: 'linear-gradient(135deg, #0f2137 0%, #1a3a5c 40%, #0d6efd 100%)', padding: '1rem' }}>
      <div className="card shadow-lg border-0 rounded-4 w-100" style={{ maxWidth: '420px', padding: '2.5rem' }}>
        <div className="d-flex flex-column align-items-center justify-content-center gap-2 mb-4">
          <img
            src={logoQK}
            alt="QKShop.vn"
            style={{ height: '50px', maxWidth: '100%', objectFit: 'contain' }}
          />
          <span className="badge bg-primary bg-opacity-10 text-primary border border-primary-subtle rounded-pill px-3 py-1 fw-semibold" style={{ fontSize: '0.78rem' }}>
            Hệ thống kho hàng - LAPTOP QKSHOP
          </span>
        </div>

        <h3 className="text-center fw-bold text-dark mb-1">Đăng nhập hệ thống</h3>
        <p className="text-center text-secondary mb-4">Hệ thống kho hàng - LAPTOP QKSHOP</p>

        <form className="d-flex flex-column gap-3" onSubmit={handleSubmit}>
          {error && <div className="alert alert-danger p-2 text-center small mb-0">{error}</div>}

          <div>
            <label htmlFor="login-username" className="form-label fw-medium text-dark">Tên đăng nhập</label>
            <input
              id="login-username"
              type="text"
              className="form-control bg-light"
              placeholder="Nhập tên đăng nhập"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
            />
          </div>

          <div>
            <label htmlFor="login-password" className="form-label fw-medium text-dark">Mật khẩu</label>
            <div className="position-relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                className="form-control bg-light pe-5 login-password-input"
                placeholder="Nhập mật khẩu"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              <button
                type="button"
                className="btn btn-link position-absolute top-50 end-0 translate-middle-y text-secondary d-flex align-items-center justify-content-center px-3 border-0 shadow-none text-decoration-none"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <style>{`
            .login-password-input::-ms-reveal,
            .login-password-input::-ms-clear {
              display: none;
            }
          `}</style>

          <button
            type="submit"
            className="btn btn-primary w-100 fw-bold py-2 mt-2"
            disabled={loading}
          >
            {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
          </button>
        </form>
      </div>
    </div>
  );
}
