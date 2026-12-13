import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import useAuthStore from '../store/authStore';
import usePaymentStore from '../store/paymentStore';
import { formatDate, labelFromEnum } from '../utils/formatters';

function paymentCopy(result) {
  const status = String(result?.status || '').toUpperCase();
  if (status === 'SUCCESS' || status === 'PAID') {
    return {
      tone: 'success',
      title: 'Thanh toán thành công',
      message: 'Gói Premium đã được kích hoạt. Hệ thống đang đồng bộ trạng thái tài khoản của bạn.',
      icon: '✓'
    };
  }
  if (status === 'FAILED' || status === 'FAIL') {
    return {
      tone: 'failed',
      title: 'Thanh toán thất bại',
      message: 'Giao dịch chưa hoàn tất. Bạn có thể thử lại hoặc chọn gói khác.',
      icon: '!'
    };
  }
  return {
    tone: 'pending',
    title: 'Đang kiểm tra thanh toán',
    message: 'Kết quả thanh toán đang được xác minh với cổng thanh toán.',
    icon: '…'
  };
}

function Subscription() {
  const [searchParams] = useSearchParams();
  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const setAuthUser = useAuthStore((state) => state.setUser);
  const isAuthenticated = Boolean(accessToken && authUser);
  const subscription = usePaymentStore((state) => state.currentSubscription);
  const loading = usePaymentStore((state) => state.loading);
  const error = usePaymentStore((state) => state.error);
  const loadSubscription = usePaymentStore((state) => state.loadSubscription);
  const clearFeedback = usePaymentStore((state) => state.clearFeedback);
  const clearUserPaymentState = usePaymentStore(
    (state) => state.clearUserPaymentState
  );
  const paymentResult = useMemo(() => {
    const orderId = searchParams.get('orderId');
    const status = searchParams.get('status');
    const provider = searchParams.get('provider');
    return orderId || status || provider ? { orderId, status, provider } : null;
  }, [searchParams]);
  const resultView = useMemo(() => paymentCopy(paymentResult), [paymentResult]);

  useEffect(() => {
    clearFeedback();
    if (isAuthenticated) {
      loadSubscription().catch(() => {});
    } else {
      clearUserPaymentState();
    }
  }, [
    clearFeedback,
    clearUserPaymentState,
    isAuthenticated,
    loadSubscription
  ]);

  useEffect(() => {
    if (!authUser || loading || error) return;
    const hasPremiumRole = Array.isArray(authUser.roles)
      && authUser.roles.includes('PREMIUM');
    const isPremium = Boolean(
      hasPremiumRole
      || (
        subscription
        && subscription.status === 'ACTIVE'
        && String(subscription.plan_code || '').toUpperCase().startsWith('PREMIUM')
      )
    );
    if (authUser.isPremium !== isPremium) {
      setAuthUser({ ...authUser, isPremium });
    }
  }, [authUser, error, loading, setAuthUser, subscription]);

  return (
    <div className="page subscription-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Tài khoản Premium</p>
          <h1>Thông tin gói dịch vụ</h1>
        </div>
        <Link className="text-link" to="/plans">Xem các gói</Link>
      </div>

      {paymentResult && (
        <div
          className={`payment-result-card payment-result-${resultView.tone}`}
          role="status"
        >
          <div className="payment-result-icon">{resultView.icon}</div>
          <div className="payment-result-copy">
            <p className="eyebrow">Kết quả VNPay</p>
            <h2>{resultView.title}</h2>
            <p>{resultView.message}</p>
            <dl>
              <div><dt>Cổng thanh toán</dt><dd>{paymentResult.provider || 'Unknown'}</dd></div>
              <div><dt>Mã đơn hàng</dt><dd>{paymentResult.orderId ? `#${paymentResult.orderId}` : 'Đang cập nhật'}</dd></div>
              <div><dt>Trạng thái</dt><dd>{labelFromEnum(paymentResult.status || 'UNKNOWN')}</dd></div>
            </dl>
          </div>
          <div className="payment-result-actions">
            <Link className="button button-primary" to="/plans">Xem gói dịch vụ</Link>
            <Link className="button button-secondary" to="/">Về trang chủ</Link>
          </div>
        </div>
      )}

      {!isAuthenticated && (
        <div className="login-required" role="status">
          <div>
            <h2>Đăng nhập để xem gói dịch vụ</h2>
            <p>Trạng thái Premium được tải theo tài khoản đang đăng nhập.</p>
          </div>
          <Link className="button button-primary" to="/login">Đăng nhập</Link>
        </div>
      )}

      {isAuthenticated && (
        <div className="subscription-user-card">
          <p>
            Đang hiển thị gói dịch vụ của <strong>{authUser.email}</strong>
          </p>
        </div>
      )}

      {isAuthenticated && loading && <LoadingState label="Đang tải gói dịch vụ..." />}
      {isAuthenticated && !loading && error && (
        <ErrorState
          error={error}
          onRetry={() => loadSubscription().catch(() => {})}
        />
      )}
      {isAuthenticated && !loading && !error && !subscription && (
        <div className="empty-state subscription-empty">
          <div>
            <h2>Chưa có gói Premium</h2>
            <p>Tài khoản này hiện chưa có gói trả phí đang hoạt động.</p>
            <Link className="button button-primary" to="/plans">Chọn gói</Link>
          </div>
        </div>
      )}
      {isAuthenticated && !loading && !error && subscription && (
        <section className="subscription-panel">
          <div className="subscription-summary">
            <div>
              <p className="eyebrow">Gói hiện tại</p>
              <h2>{subscription.plan_name}</h2>
              <p>{subscription.plan_code}</p>
            </div>
            <span className="tag">{labelFromEnum(subscription.status)}</span>
          </div>
          <dl className="payment-facts">
            <div><dt>User ID</dt><dd>{subscription.user_id}</dd></div>
            <div><dt>Đơn hàng</dt><dd>#{subscription.source_order_id}</dd></div>
            <div><dt>Bắt đầu chu kỳ</dt><dd>{formatDate(subscription.current_period_start)}</dd></div>
            <div><dt>Kết thúc chu kỳ</dt><dd>{formatDate(subscription.current_period_end)}</dd></div>
            <div><dt>Kích hoạt lúc</dt><dd>{formatDate(subscription.started_at)}</dd></div>
            <div><dt>Mã giao dịch</dt><dd>{subscription.provider_reference || 'Chưa có'}</dd></div>
          </dl>
        </section>
      )}
    </div>
  );
}

export default Subscription;
