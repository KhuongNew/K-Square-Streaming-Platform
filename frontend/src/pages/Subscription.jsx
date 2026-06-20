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
      title: 'Thanh toan thanh cong',
      message: 'Goi Premium da duoc kich hoat. He thong dang dong bo trang thai tai khoan cua ban.',
      icon: '✓'
    };
  }
  if (status === 'FAILED' || status === 'FAIL') {
    return {
      tone: 'failed',
      title: 'Thanh toan that bai',
      message: 'Giao dich chua hoan tat. Ban co the thu lai hoac chon goi khac.',
      icon: '!'
    };
  }
  return {
    tone: 'pending',
    title: 'Dang kiem tra thanh toan',
    message: 'Ket qua thanh toan dang duoc xac minh voi cong thanh toan.',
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
    if (!authUser) return;
    const isPremium = Boolean(
      subscription
      && subscription.status === 'ACTIVE'
      && String(subscription.plan_code || '').toUpperCase().startsWith('PREMIUM')
    );
    if (authUser.isPremium !== isPremium) {
      setAuthUser({ ...authUser, isPremium });
    }
  }, [authUser, setAuthUser, subscription]);

  return (
    <div className="page subscription-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Tai khoan Premium</p>
          <h1>Thong tin goi dich vu</h1>
        </div>
        <Link className="text-link" to="/plans">Xem cac goi</Link>
      </div>

      {paymentResult && (
        <div
          className={`payment-result-card payment-result-${resultView.tone}`}
          role="status"
        >
          <div className="payment-result-icon">{resultView.icon}</div>
          <div className="payment-result-copy">
            <p className="eyebrow">VNPay callback</p>
            <h2>{resultView.title}</h2>
            <p>{resultView.message}</p>
            <dl>
              <div><dt>Cong thanh toan</dt><dd>{paymentResult.provider || 'Unknown'}</dd></div>
              <div><dt>Ma don hang</dt><dd>{paymentResult.orderId ? `#${paymentResult.orderId}` : 'Dang cap nhat'}</dd></div>
              <div><dt>Trang thai</dt><dd>{labelFromEnum(paymentResult.status || 'UNKNOWN')}</dd></div>
            </dl>
          </div>
          <div className="payment-result-actions">
            <Link className="button button-primary" to="/plans">Xem goi dich vu</Link>
            <Link className="button button-secondary" to="/">Ve trang chu</Link>
          </div>
        </div>
      )}

      {!isAuthenticated && (
        <div className="login-required" role="status">
          <div>
            <h2>Dang nhap de xem goi dich vu</h2>
            <p>Trang thai Premium duoc tai theo tai khoan dang dang nhap.</p>
          </div>
          <Link className="button button-primary" to="/login">Dang nhap</Link>
        </div>
      )}

      {isAuthenticated && (
        <div className="subscription-user-card">
          <p>
            Dang hien thi goi dich vu cua <strong>{authUser.email}</strong>
          </p>
        </div>
      )}

      {isAuthenticated && loading && <LoadingState label="Dang tai goi dich vu..." />}
      {isAuthenticated && !loading && error && (
        <ErrorState
          error={error}
          onRetry={() => loadSubscription().catch(() => {})}
        />
      )}
      {isAuthenticated && !loading && !error && !subscription && (
        <div className="empty-state subscription-empty">
          <div>
            <h2>Chua co goi Premium</h2>
            <p>Tai khoan nay hien chua co goi tra phi dang hoat dong.</p>
            <Link className="button button-primary" to="/plans">Chon goi</Link>
          </div>
        </div>
      )}
      {isAuthenticated && !loading && !error && subscription && (
        <section className="subscription-panel">
          <div className="subscription-summary">
            <div>
              <p className="eyebrow">Goi hien tai</p>
              <h2>{subscription.plan_name}</h2>
              <p>{subscription.plan_code}</p>
            </div>
            <span className="tag">{labelFromEnum(subscription.status)}</span>
          </div>
          <dl className="payment-facts">
            <div><dt>User ID</dt><dd>{subscription.user_id}</dd></div>
            <div><dt>Don hang</dt><dd>#{subscription.source_order_id}</dd></div>
            <div><dt>Bat dau chu ky</dt><dd>{formatDate(subscription.current_period_start)}</dd></div>
            <div><dt>Ket thuc chu ky</dt><dd>{formatDate(subscription.current_period_end)}</dd></div>
            <div><dt>Kich hoat luc</dt><dd>{formatDate(subscription.started_at)}</dd></div>
            <div><dt>Ma giao dich</dt><dd>{subscription.provider_reference || 'Chua co'}</dd></div>
          </dl>
        </section>
      )}
    </div>
  );
}

export default Subscription;
