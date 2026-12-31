import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import useAuthStore from '../store/authStore';
import apiClient from '../services/apiClient';
import { changePassword } from '../services/authApi';
import {
  getCurrentUserPaymentHistory,
  getCurrentUserSubscription
} from '../services/paymentApi';
import { formatDate } from '../utils/formatters';
import '../assets/css/profile.css';

const TABS = [
  { id: 'account', label: 'Tài khoản' },
  { id: 'premium', label: 'Gói Premium' },
  { id: 'security', label: 'Bảo mật' }
];

function formatPlanDisplayName(subscription, isAdmin, isPremium) {
  if (isAdmin) return 'Quản trị hệ thống';
  const code = String(subscription?.plan_code || '').toUpperCase();
  if (code === 'PREMIUM_YEARLY' || code === 'PREMIUM_YEAR') return 'Premium Theo năm';
  if (code === 'PREMIUM_MONTHLY' || code === 'PREMIUM_MONTH') return 'Premium Theo tháng';
  if (isPremium) return 'Gói Premium';
  return 'Gói Miễn phí';
}

function formatPaymentStatus(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'PAID' || s === 'SUCCEEDED') return { text: 'Thành công', cls: 'success' };
  if (s === 'PENDING') return { text: 'Đang xử lý', cls: 'pending' };
  if (s === 'CANCELED') return { text: 'Đã hủy', cls: 'muted' };
  if (s === 'EXPIRED') return { text: 'Hết hạn', cls: 'muted' };
  return { text: 'Thất bại', cls: 'error' };
}

function formatProviderName(provider) {
  const p = String(provider || '').toUpperCase();
  if (p === 'VNPAY') return 'VNPay';
  if (p === 'MOMO') return 'MoMo';
  if (p === 'MOCK') return 'Thanh toán thử nghiệm';
  return provider || 'Khác';
}

function formatCurrencyVnd(amount, currency = 'VND') {
  const num = Number(amount || 0);
  if (currency === 'VND') return `${num.toLocaleString('vi-VN')} đ`;
  return `${num.toLocaleString('vi-VN')} ${currency}`;
}

function EyeIcon({ visible }) {
  if (visible) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function Settings() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const clearSession = useAuthStore((state) => state.clearSession);

  const rawTab = searchParams.get('tab');
  const activeTab = TABS.some((t) => t.id === rawTab) ? rawTab : 'account';

  const [profile, setProfile] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [showPass, setShowPass] = useState({
    current: false,
    next: false,
    confirm: false
  });
  const [passwordWorking, setPasswordWorking] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState({ type: '', message: '' });

  async function loadAccountData() {
    if (!accessToken) {
      navigate('/login');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.get('/api/auth/profile');
      const nextProfile = response.data.data.profile;
      let nextSub = null;
      try {
        nextSub = await getCurrentUserSubscription();
      } catch {
        nextSub = null;
      }
      const isPremium = Boolean(
        nextSub
        && nextSub.status === 'ACTIVE'
        && String(nextSub.plan_code || '').toUpperCase().startsWith('PREMIUM')
      );
      const mergedProfile = { ...nextProfile, isPremium };
      setProfile(mergedProfile);
      setSubscription(nextSub);
      setUser({ ...authUser, ...mergedProfile });
    } catch (err) {
      setError(err?.message || 'Không thể tải thông tin cài đặt.');
    } finally {
      setLoading(false);
    }
  }

  async function loadPaymentHistory() {
    if (!accessToken) return;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const rows = await getCurrentUserPaymentHistory(50);
      setHistory(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setHistoryError(err?.message || 'Không thể tải lịch sử thanh toán.');
    } finally {
      setHistoryLoading(false);
    }
  }

  useEffect(() => {
    loadAccountData();
    loadPaymentHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  function selectTab(tabId) {
    setSearchParams({ tab: tabId }, { replace: true });
  }

  async function submitPasswordChange(event) {
    event.preventDefault();
    setPasswordStatus({ type: '', message: '' });

    if (!passwordForm.currentPassword || !passwordForm.newPassword) {
      setPasswordStatus({ type: 'error', message: 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.' });
      return;
    }
    if (passwordForm.newPassword.length < 8) {
      setPasswordStatus({ type: 'error', message: 'Mật khẩu mới cần có ít nhất 8 ký tự.' });
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordStatus({ type: 'error', message: 'Mật khẩu xác nhận không khớp.' });
      return;
    }

    setPasswordWorking(true);
    try {
      const result = await changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword
      });
      setPasswordStatus({
        type: 'success',
        message: result?.message || 'Đổi mật khẩu thành công. Đang chuyển về trang đăng nhập...'
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      window.setTimeout(() => {
        clearSession();
        navigate('/login');
      }, 900);
    } catch (requestError) {
      setPasswordStatus({
        type: 'error',
        message: requestError?.message || 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.'
      });
    } finally {
      setPasswordWorking(false);
    }
  }

  if (loading) {
    return (
      <div className="pf-page">
        <div className="pf-state-card">Đang tải cài đặt tài khoản...</div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="pf-page">
        <div className="pf-state-card pf-state-card--error">
          <p>{error || 'Không thể tải dữ liệu cài đặt.'}</p>
          <button type="button" className="pf-btn pf-btn--primary" onClick={loadAccountData}>
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  const isAdmin = profile.role === 'ADMIN' || profile.roles?.includes('ADMIN');
  const planDisplayName = formatPlanDisplayName(subscription, isAdmin, profile.isPremium);

  return (
    <div className="pf-page">
      <div className="st-header">
        <div>
          <h1 className="st-title">Cài đặt</h1>
          <p className="st-subtitle">Quản lý thông tin tài khoản, gói Premium và bảo mật đăng nhập.</p>
        </div>
        <Link to="/profile" className="pf-btn pf-btn--outline">
          ← Quay lại Hồ sơ
        </Link>
      </div>

      {error && <div className="pf-alert pf-alert--error">{error}</div>}

      <div className="st-tabs" role="tablist" aria-label="Danh mục cài đặt">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`st-tab-btn ${activeTab === tab.id ? 'is-active' : ''}`}
            onClick={() => selectTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ─── TAB 1: TÀI KHOẢN ─── */}
      {activeTab === 'account' && (
        <section className="st-panel" role="tabpanel">
          <h2 className="st-panel-title">Thông tin tài khoản</h2>
          <div className="st-info-grid">
            <div className="st-info-item">
              <span className="st-info-label">Email</span>
              <strong className="st-info-value">{profile.email}</strong>
            </div>

            <div className="st-info-item">
              <span className="st-info-label">Trạng thái xác nhận</span>
              <strong className={`st-verify-badge ${profile.emailVerifiedAt ? 'is-verified' : 'is-unverified'}`}>
                {profile.emailVerifiedAt ? 'Đã xác nhận' : 'Chưa xác nhận'}
              </strong>
            </div>

            <div className="st-info-item">
              <span className="st-info-label">Ngày tham gia</span>
              <strong className="st-info-value">{formatDate(profile.createdAt)}</strong>
            </div>
          </div>
        </section>
      )}

      {/* ─── TAB 2: GÓI PREMIUM ─── */}
      {activeTab === 'premium' && (
        <div className="st-stack" role="tabpanel">
          <section className="st-panel st-plan-panel">
            <div className="st-plan-left">
              <div className={`st-plan-icon ${profile.isPremium ? 'is-premium' : ''}`}>
                <img
                  src={isAdmin ? '/acc-admin.svg' : profile.isPremium ? '/acc-pre.svg' : '/acc-free.svg'}
                  alt=""
                />
              </div>
              <div>
                <span className="st-info-label">Gói hiện tại</span>
                <h2 className={`st-plan-name ${profile.isPremium ? 'is-premium' : ''}`}>
                  {planDisplayName}
                </h2>
                {!isAdmin && (
                  <p className="st-plan-expiry">
                    {subscription?.current_period_end
                      ? `Ngày hết hạn: ${formatDate(subscription.current_period_end)}`
                      : 'Chưa có gói trả phí đang hoạt động'}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              className="pf-btn pf-btn--primary"
              onClick={() => navigate(isAdmin ? '/admin/media' : '/plans')}
            >
              {isAdmin ? 'Trang quản trị' : profile.isPremium ? 'Quản lý gói' : 'Nâng cấp Premium'}
            </button>
          </section>

          <section className="st-panel">
            <div className="pf-section-head">
              <h2 className="st-panel-title" style={{ margin: 0 }}>Lịch sử thanh toán</h2>
            </div>

            {historyLoading ? (
              <div className="pf-state-card">Đang tải lịch sử thanh toán...</div>
            ) : historyError ? (
              <div className="pf-state-card pf-state-card--error">
                <p>{historyError}</p>
                <button type="button" className="pf-btn pf-btn--outline" onClick={loadPaymentHistory}>
                  Thử lại
                </button>
              </div>
            ) : history.length === 0 ? (
              <div className="pf-state-card">
                <p>Chưa có giao dịch thanh toán nào.</p>
                <button type="button" className="pf-btn pf-btn--outline" onClick={() => navigate('/plans')}>
                  Xem các gói Premium
                </button>
              </div>
            ) : (
              <div className="st-history-table-wrap">
                <table className="st-history-table">
                  <thead>
                    <tr>
                      <th>Gói dịch vụ</th>
                      <th>Mã giao dịch</th>
                      <th>Phương thức</th>
                      <th>Số tiền</th>
                      <th>Ngày thanh toán</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((tx) => {
                      const statusMeta = formatPaymentStatus(tx.status);
                      const txCode = tx.provider_reference || tx.order_code || '—';
                      return (
                        <tr key={tx.id}>
                          <td><strong>{tx.plan_name || tx.plan_code}</strong></td>
                          <td className="st-tx-code">{txCode}</td>
                          <td>{formatProviderName(tx.provider)}</td>
                          <td>{formatCurrencyVnd(tx.amount, tx.currency)}</td>
                          <td>{formatDate(tx.paid_at || tx.created_at)}</td>
                          <td>
                            <span className={`st-status-pill st-status-pill--${statusMeta.cls}`}>
                              {statusMeta.text}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ─── TAB 3: BẢO MẬT ─── */}
      {activeTab === 'security' && (
        <section className="st-panel" role="tabpanel">
          <div className="st-security-head">
            <h2 className="st-panel-title">Đổi mật khẩu</h2>
            <p className="st-subtitle">
              Mật khẩu mới cần có ít nhất 8 ký tự. Sau khi cập nhật, bạn sẽ cần đăng nhập lại.
            </p>
          </div>

          <form className="st-password-form" onSubmit={submitPasswordChange}>
            <div className="pf-field">
              <label htmlFor="st-current-password">Mật khẩu hiện tại</label>
              <div className="st-password-input-wrap">
                <input
                  id="st-current-password"
                  type={showPass.current ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={passwordForm.currentPassword}
                  onChange={(e) => setPasswordForm((cur) => ({ ...cur, currentPassword: e.target.value }))}
                  placeholder="Nhập mật khẩu hiện tại"
                />
                <button
                  type="button"
                  className="st-eye-btn"
                  onClick={() => setShowPass((cur) => ({ ...cur, current: !cur.current }))}
                  aria-label={showPass.current ? 'Ẩn mật khẩu hiện tại' : 'Hiện mật khẩu hiện tại'}
                >
                  <EyeIcon visible={showPass.current} />
                </button>
              </div>
            </div>

            <div className="pf-field">
              <label htmlFor="st-new-password">Mật khẩu mới</label>
              <div className="st-password-input-wrap">
                <input
                  id="st-new-password"
                  type={showPass.next ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={passwordForm.newPassword}
                  onChange={(e) => setPasswordForm((cur) => ({ ...cur, newPassword: e.target.value }))}
                  placeholder="Ít nhất 8 ký tự"
                />
                <button
                  type="button"
                  className="st-eye-btn"
                  onClick={() => setShowPass((cur) => ({ ...cur, next: !cur.next }))}
                  aria-label={showPass.next ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                >
                  <EyeIcon visible={showPass.next} />
                </button>
              </div>
            </div>

            <div className="pf-field">
              <label htmlFor="st-confirm-password">Xác nhận mật khẩu mới</label>
              <div className="st-password-input-wrap">
                <input
                  id="st-confirm-password"
                  type={showPass.confirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={passwordForm.confirmPassword}
                  onChange={(e) => setPasswordForm((cur) => ({ ...cur, confirmPassword: e.target.value }))}
                  placeholder="Nhập lại mật khẩu mới"
                />
                <button
                  type="button"
                  className="st-eye-btn"
                  onClick={() => setShowPass((cur) => ({ ...cur, confirm: !cur.confirm }))}
                  aria-label={showPass.confirm ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                >
                  <EyeIcon visible={showPass.confirm} />
                </button>
              </div>
            </div>

            {passwordStatus.message && (
              <div
                className={`pf-alert ${passwordStatus.type === 'success' ? 'pf-alert--success' : 'pf-alert--error'}`}
                role="status"
              >
                {passwordStatus.message}
              </div>
            )}

            <div>
              <button type="submit" className="pf-btn pf-btn--primary" disabled={passwordWorking}>
                {passwordWorking ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
