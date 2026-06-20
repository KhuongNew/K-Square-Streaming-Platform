import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import useAuthStore from '../store/authStore';
import usePaymentStore from '../store/paymentStore';
import { formatDate, labelFromEnum } from '../utils/formatters';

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
          <p className="eyebrow">Payment account state</p>
          <h1>Subscription</h1>
        </div>
        <Link className="text-link" to="/plans">Browse plans</Link>
      </div>

      {paymentResult && (
        <div
          className={`payment-result-banner payment-result-${String(paymentResult.status || 'unknown').toLowerCase()}`}
          role="status"
        >
          <strong>Payment result: {labelFromEnum(paymentResult.status || 'UNKNOWN')}</strong>
          <p>
            Provider: {paymentResult.provider || 'Unknown'}
            {paymentResult.orderId ? ` | Order #${paymentResult.orderId}` : ''}
          </p>
        </div>
      )}

      {!isAuthenticated && (
        <div className="login-required" role="status">
          <div>
            <h2>Log in to view your subscription</h2>
            <p>Subscription state is loaded from your authenticated user context.</p>
          </div>
          <Link className="button button-primary" to="/login">Log in</Link>
        </div>
      )}

      {isAuthenticated && (
        <div className="dev-user-panel">
          <p>
            Showing subscription for <strong>{authUser.email}</strong>.
          </p>
        </div>
      )}

      {isAuthenticated && loading && <LoadingState label="Loading subscription..." />}
      {isAuthenticated && !loading && error && (
        <ErrorState
          error={error}
          onRetry={() => loadSubscription().catch(() => {})}
        />
      )}
      {isAuthenticated && !loading && !error && !subscription && (
        <div className="empty-state subscription-empty">
          <div>
            <h2>No active subscription</h2>
            <p>This user does not currently have an active paid plan.</p>
            <Link className="button button-primary" to="/plans">Choose a plan</Link>
          </div>
        </div>
      )}
      {isAuthenticated && !loading && !error && subscription && (
        <section className="subscription-panel">
          <div className="subscription-summary">
            <div>
              <p className="eyebrow">Current plan</p>
              <h2>{subscription.plan_name}</h2>
              <p>{subscription.plan_code}</p>
            </div>
            <span className="tag">{labelFromEnum(subscription.status)}</span>
          </div>
          <dl className="payment-facts">
            <div><dt>User ID</dt><dd>{subscription.user_id}</dd></div>
            <div><dt>Source order</dt><dd>#{subscription.source_order_id}</dd></div>
            <div><dt>Period start</dt><dd>{formatDate(subscription.current_period_start)}</dd></div>
            <div><dt>Period end</dt><dd>{formatDate(subscription.current_period_end)}</dd></div>
            <div><dt>Started</dt><dd>{formatDate(subscription.started_at)}</dd></div>
            <div><dt>Provider reference</dt><dd>{subscription.provider_reference || 'Not available'}</dd></div>
          </dl>
        </section>
      )}
    </div>
  );
}

export default Subscription;
