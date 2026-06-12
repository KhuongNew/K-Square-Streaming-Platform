import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import useAuthStore from '../store/authStore';
import usePaymentStore from '../store/paymentStore';
import { formatDate, labelFromEnum } from '../utils/formatters';

function Subscription() {
  const [searchParams] = useSearchParams();
  const authUserId = useAuthStore((state) => state.user?.id);
  const subscription = usePaymentStore((state) => state.currentSubscription);
  const loading = usePaymentStore((state) => state.loading);
  const error = usePaymentStore((state) => state.error);
  const loadSubscription = usePaymentStore((state) => state.loadSubscription);
  const clearFeedback = usePaymentStore((state) => state.clearFeedback);
  const [devUserId, setDevUserId] = useState('1');
  const paymentResult = useMemo(() => {
    const orderId = searchParams.get('orderId');
    const status = searchParams.get('status');
    const provider = searchParams.get('provider');
    return orderId || status || provider ? { orderId, status, provider } : null;
  }, [searchParams]);

  const effectiveUserId = useMemo(
    () => authUserId || Number(devUserId),
    [authUserId, devUserId]
  );

  useEffect(() => {
    clearFeedback();
    if (Number.isSafeInteger(effectiveUserId) && effectiveUserId > 0) {
      loadSubscription(effectiveUserId).catch(() => {});
    }
  }, [clearFeedback, effectiveUserId, loadSubscription]);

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

      <div className="dev-user-panel">
        {authUserId ? (
          <p>Showing subscription for authenticated user ID <strong>{authUserId}</strong>.</p>
        ) : (
          <label>
            Dev-only fallback user ID
            <input
              type="number"
              min="1"
              step="1"
              value={devUserId}
              onChange={(event) => setDevUserId(event.target.value)}
            />
          </label>
        )}
      </div>

      {loading && <LoadingState label="Loading subscription..." />}
      {!loading && error && (
        <ErrorState
          error={error}
          onRetry={() => loadSubscription(effectiveUserId).catch(() => {})}
        />
      )}
      {!loading && !error && !subscription && (
        <div className="empty-state subscription-empty">
          <div>
            <h2>No active subscription</h2>
            <p>This user does not currently have an active paid plan.</p>
            <Link className="button button-primary" to="/plans">Choose a plan</Link>
          </div>
        </div>
      )}
      {!loading && !error && subscription && (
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
