import { useEffect } from 'react';
import { Link } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import useAuthStore from '../store/authStore';
import usePaymentStore from '../store/paymentStore';
import { formatMoney, labelFromEnum } from '../utils/formatters';

function parseFeatures(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function Plans() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const isAuthenticated = Boolean(accessToken && authUser);
  const plans = usePaymentStore((state) => state.plans);
  const selectedPlan = usePaymentStore((state) => state.selectedPlan);
  const currentOrder = usePaymentStore((state) => state.currentOrder);
  const checkout = usePaymentStore((state) => state.checkout);
  const checkoutProvider = usePaymentStore((state) => state.checkoutProvider);
  const checkoutError = usePaymentStore((state) => state.checkoutError);
  const isCreatingCheckout = usePaymentStore((state) => state.isCreatingCheckout);
  const loading = usePaymentStore((state) => state.loading);
  const error = usePaymentStore((state) => state.error);
  const resultMessage = usePaymentStore((state) => state.resultMessage);
  const loadPlans = usePaymentStore((state) => state.loadPlans);
  const setCheckoutProvider = usePaymentStore((state) => state.setCheckoutProvider);
  const selectPlan = usePaymentStore((state) => state.selectPlan);
  const createCheckout = usePaymentStore((state) => state.createCheckout);
  const mockSuccess = usePaymentStore((state) => state.mockSuccess);
  const mockFail = usePaymentStore((state) => state.mockFail);
  const clearFeedback = usePaymentStore((state) => state.clearFeedback);
  const clearUserPaymentState = usePaymentStore(
    (state) => state.clearUserPaymentState
  );

  useEffect(() => {
    loadPlans().catch(() => {});
    if (!isAuthenticated) {
      clearUserPaymentState();
    }
    return clearFeedback;
  }, [clearFeedback, clearUserPaymentState, isAuthenticated, loadPlans]);

  async function handleCreateOrder(plan) {
    if (!isAuthenticated) {
      return;
    }
    selectPlan(plan);
    await createCheckout({
      planCode: plan.code,
      provider: checkoutProvider
    }).catch(() => {});
  }

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Payment foundation</p>
          <h1>Plans</h1>
        </div>
        <Link className="text-link" to="/subscription">View subscription</Link>
      </div>

      {isAuthenticated ? (
        <div className="dev-user-panel">
          <p>
            Checkout will use the signed-in account <strong>{authUser.email}</strong>.
          </p>
        </div>
      ) : (
        <div className="login-required" role="status">
          <div>
            <h2>Log in to start checkout</h2>
            <p>Payment orders are linked to your authenticated account.</p>
          </div>
          <Link className="button button-primary" to="/login">Log in</Link>
        </div>
      )}

      <fieldset className="provider-selector">
        <legend>Checkout provider</legend>
        <label>
          <input
            type="radio"
            name="checkoutProvider"
            value="MOCK"
            checked={checkoutProvider === 'MOCK'}
            onChange={() => setCheckoutProvider('MOCK')}
          />
          MOCK
        </label>
        <label>
          <input
            type="radio"
            name="checkoutProvider"
            value="VNPAY"
            checked={checkoutProvider === 'VNPAY'}
            onChange={() => setCheckoutProvider('VNPAY')}
          />
          VNPay Sandbox
        </label>
        <p>
          VNPay Sandbox requires backend merchant credentials. If unavailable,
          use MOCK for local development.
        </p>
      </fieldset>

      {loading && plans.length === 0 && <LoadingState label="Loading payment plans..." />}
      {!loading && error && plans.length === 0 && (
        <ErrorState error={error} onRetry={() => loadPlans().catch(() => {})} />
      )}

      {plans.length > 0 && (
        <div className="plan-grid">
          {plans.map((plan) => {
            const features = parseFeatures(plan.features_json);
            const isSelected = selectedPlan?.id === plan.id;

            return (
              <article className={`plan-card ${isSelected ? 'selected' : ''}`} key={plan.id}>
                <div>
                  <span className="tag">{labelFromEnum(plan.billing_interval)}</span>
                  <h2>{plan.name}</h2>
                  <p className="plan-code">{plan.code}</p>
                </div>
                <p className="plan-price">
                  {formatMoney(plan.price, plan.currency)}
                  <span>{plan.billing_interval === 'NONE' ? ' no billing period' : ` per ${plan.billing_interval.toLowerCase()}`}</span>
                </p>
                <p className="muted-text">{plan.description || 'No description available.'}</p>
                <ul className="feature-list">
                  {features.length > 0 ? features.map((feature) => (
                    <li key={feature}>{labelFromEnum(feature)}</li>
                  )) : <li>Plan features not listed</li>}
                </ul>
                <button
                  className="button button-primary button-full"
                  type="button"
                  disabled={loading || isCreatingCheckout || !isAuthenticated}
                  onClick={() => handleCreateOrder(plan)}
                >
                  {isCreatingCheckout && isSelected
                    ? 'Starting checkout...'
                    : checkoutProvider === 'VNPAY'
                      ? 'Pay with VNPay Sandbox'
                      : 'Create mock order'}
                </button>
              </article>
            );
          })}
        </div>
      )}

      {error && plans.length > 0 && <ErrorState error={error} />}
      {checkoutError && (
        <div className="checkout-message checkout-error" role="alert">
          <strong>{checkoutError.code || 'VNPAY_UNAVAILABLE'}</strong>
          <p>{checkoutError.message}</p>
        </div>
      )}
      {resultMessage && <p className="form-status success" role="status">{resultMessage}</p>}

      {currentOrder && (
        <section className="order-panel" aria-labelledby="current-order-title">
          <div className="section-heading section-heading-row">
            <div>
              <p className="eyebrow">Current checkout order</p>
              <h2 id="current-order-title">Order #{currentOrder.id}</h2>
            </div>
            <span className="tag tag-neutral">{labelFromEnum(currentOrder.status)}</span>
          </div>
          <dl className="payment-facts">
            <div><dt>Plan</dt><dd>{currentOrder.plan_code}</dd></div>
            <div><dt>Amount</dt><dd>{formatMoney(currentOrder.amount, currentOrder.currency)}</dd></div>
            <div><dt>Provider</dt><dd>{currentOrder.provider}</dd></div>
            <div><dt>Order code</dt><dd>{currentOrder.order_code}</dd></div>
          </dl>
          {checkout && !checkout.available && (
            <p className="form-status error">{checkout.message}</p>
          )}
          {currentOrder.provider === 'MOCK' && currentOrder.status === 'PENDING' && checkout?.available && (
            <div className="button-row">
              <button className="button button-primary" type="button" disabled={loading} onClick={() => mockSuccess().catch(() => {})}>
                Mock success
              </button>
              <button className="button button-danger" type="button" disabled={loading} onClick={() => mockFail().catch(() => {})}>
                Mock fail
              </button>
            </div>
          )}
          {currentOrder.status === 'PAID' && (
            <Link className="button button-secondary" to="/subscription">Open subscription</Link>
          )}
        </section>
      )}
    </div>
  );
}

export default Plans;
