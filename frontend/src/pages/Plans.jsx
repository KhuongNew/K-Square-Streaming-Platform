import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import useAuthStore from '../store/authStore';
import usePaymentStore from '../store/paymentStore';
import { formatMoney, labelFromEnum } from '../utils/formatters';
import '../assets/css/plans.css';

function parseFeatures(value) {
  if (Array.isArray(value)) return value;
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

function billingPeriod(plan) {
  const interval = String(plan.billing_interval || '').toUpperCase();
  const code = String(plan.code || '').toUpperCase();
  if (interval === 'YEAR' || interval === 'YEARLY' || code.includes('YEAR')) return '/nam';
  if (interval === 'NONE' || code === 'FREE') return '';
  return '/thang';
}

function displayFeature(feature) {
  const labels = {
    PUBLIC_MEDIA: 'Nghe noi dung cong khai',
    PREMIUM_MEDIA: 'Mo khoa noi dung Premium',
    AI_LYRICS_METADATA: 'Loi bai hat dong bo theo thoi gian'
  };
  return labels[feature] || labelFromEnum(feature);
}

function Plans() {
  const navigate = useNavigate();
  const [showProviderSelector, setShowProviderSelector] = useState(false);
  const [selectedPlanForCheckout, setSelectedPlanForCheckout] = useState(null);

  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const isAuthenticated = Boolean(accessToken && authUser);
  const plans = usePaymentStore((state) => state.plans);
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
  const clearUserPaymentState = usePaymentStore((state) => state.clearUserPaymentState);

  useEffect(() => {
    loadPlans().then((loadedPlans) => {
      const freePlan = loadedPlans?.find((plan) => plan.code === 'FREE');
      if (freePlan) selectPlan(freePlan);
    }).catch(() => {});

    if (!isAuthenticated) clearUserPaymentState();
    return clearFeedback;
  }, [clearFeedback, clearUserPaymentState, isAuthenticated, loadPlans, selectPlan]);

  const handleUpgradeClick = (plan) => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    setSelectedPlanForCheckout(plan);
    setShowProviderSelector(true);
  };

  const handleConfirmPayment = async () => {
    if (!selectedPlanForCheckout) return;
    selectPlan(selectedPlanForCheckout);
    await createCheckout({
      planCode: selectedPlanForCheckout.code,
      provider: checkoutProvider
    }).catch(() => {});
    setShowProviderSelector(false);
  };

  return (
    <div className="plans-page">
      <div className="plans-header">
        <h1 className="plans-title">Chon goi dich vu</h1>
        <p className="plans-subtitle">Mo khoa thu vien nhac Premium va loi bai hat dong bo voi VNPay.</p>
      </div>

      {loading && plans.length === 0 && <LoadingState label="Dang tai goi dich vu..." />}
      {!loading && error && plans.length === 0 && (
        <ErrorState error={error} onRetry={() => loadPlans().catch(() => {})} />
      )}

      {plans.length > 0 && (
        <>
          <div className="plans-cards-section">
            {plans.map((plan) => {
              const features = parseFeatures(plan.features_json);
              const code = String(plan.code || '').toUpperCase();
              const isPremium = code.includes('PREMIUM');
              const isPremiumYear = code.includes('YEAR');
              const isPremiumMonth = isPremium && !isPremiumYear;
              const isFree = code === 'FREE';
              const isCurrent = isFree || currentOrder?.plan_code === plan.code;

              return (
                <div
                  key={plan.id}
                  className={`plan-card-wrapper ${isPremium ? 'premium' : ''} ${isPremiumYear ? 'premium-year' : ''}`}
                >
                  {isPremiumMonth && <div className="popular-badge">PHO BIEN</div>}
                  {isPremiumYear && <div className="popular-badge super-deal-badge">TIET KIEM</div>}

                  <div className={`plan-card ${isPremium ? 'premium-card' : 'free-card'}`}>
                    <div className="plan-card-header">
                      <h2 className="plan-name">{plan.name}</h2>
                      <p className="plan-description">{plan.description || 'Chua co mo ta.'}</p>
                    </div>

                    <div className="plan-price-section">
                      <div className="plan-price">
                        <span className="amount">{formatMoney(plan.price, plan.currency || 'VND')}</span>
                        <span className="period">{billingPeriod(plan)}</span>
                      </div>
                    </div>

                    <button
                      className={`plan-action-btn ${isPremium ? 'premium-btn' : 'current-btn'}`}
                      onClick={() => handleUpgradeClick(plan)}
                      disabled={isCurrent || !isAuthenticated || isCreatingCheckout}
                    >
                      {isCurrent ? 'Goi hien tai' : isPremium ? 'Nang cap ngay' : 'Chon'}
                    </button>

                    <ul className="plan-features">
                      {features.length > 0 ? (
                        features.map((feature, index) => (
                          <li key={index} className="feature-item">
                            <svg className="feature-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                              {isPremium ? (
                                <path d="M20 6L9 17l-5-5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                              ) : (
                                <circle cx="12" cy="12" r="1" fill="currentColor" />
                              )}
                            </svg>
                            <span>{displayFeature(feature)}</span>
                          </li>
                        ))
                      ) : (
                        <li className="feature-item">Chua co thong tin tinh nang</li>
                      )}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="compare-plans-section">
            <h2 className="compare-title">So sanh goi dich vu</h2>
            <div className="table-wrapper">
              <table className="compare-table">
                <thead>
                  <tr>
                    <th className="features-col">Tinh nang</th>
                    <th className="plan-col">Goi mien phi</th>
                    <th className="plan-col premium-col">Goi Premium</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const freePlan = plans.find((plan) => plan.code === 'FREE' || !String(plan.code || '').includes('PREMIUM'));
                    const premiumPlan = plans.find((plan) => String(plan.code || '').includes('PREMIUM'));
                    const freeFeatures = parseFeatures(freePlan?.features_json || []);
                    const premiumFeatures = parseFeatures(premiumPlan?.features_json || []);
                    const allFeatures = [...new Set([...freeFeatures, ...premiumFeatures])];

                    return allFeatures.map((feature, index) => (
                      <tr key={index}>
                        <td className="features-col">{displayFeature(feature)}</td>
                        <td className="plan-cell">{freeFeatures.includes(feature) ? 'Co' : '-'}</td>
                        <td className="plan-cell premium-col">{premiumFeatures.includes(feature) ? 'Co' : '-'}</td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
            <p className="cancellation-notice">
              Thanh toan qua VNPay sandbox bang VND. Goi co the thay doi theo cau hinh backend.
            </p>
          </div>
        </>
      )}

      {showProviderSelector && (
        <div className="modal-overlay" onClick={() => setShowProviderSelector(false)}>
          <div className="payment-modal" onClick={(event) => event.stopPropagation()}>
            <h2>Chon cong thanh toan</h2>
            <p>Chon phuong thuc thanh toan de tiep tuc nang cap.</p>

            <div className="provider-options">
              <label className="provider-option">
                <input
                  type="radio"
                  name="provider"
                  value="MOCK"
                  checked={checkoutProvider === 'MOCK'}
                  onChange={() => setCheckoutProvider('MOCK')}
                />
                <span className="option-label">
                  <strong>MOCK</strong>
                  <small>Thanh toan gia lap trong moi truong dev</small>
                </span>
              </label>

              <label className="provider-option">
                <input
                  type="radio"
                  name="provider"
                  value="VNPAY"
                  checked={checkoutProvider === 'VNPAY'}
                  onChange={() => setCheckoutProvider('VNPAY')}
                />
                <span className="option-label">
                  <strong>VNPay Sandbox</strong>
                  <small>Thanh toan sandbox bang tien Viet Nam</small>
                </span>
              </label>
            </div>

            <div className="modal-actions">
              <button className="modal-btn cancel-btn" onClick={() => setShowProviderSelector(false)}>
                Huy
              </button>
              <button
                className="modal-btn confirm-btn"
                onClick={handleConfirmPayment}
                disabled={isCreatingCheckout}
              >
                {isCreatingCheckout ? 'Dang xu ly...' : 'Tiep tuc'}
              </button>
            </div>
          </div>
        </div>
      )}

      {checkoutError && (
        <div className="error-banner" role="alert">
          <strong>{checkoutError.code || 'VNPAY_UNAVAILABLE'}</strong>
          <p>{checkoutError.message}</p>
        </div>
      )}

      {resultMessage && <div className="success-banner" role="status">{resultMessage}</div>}

      {currentOrder && (
        <div className="current-order-section">
          <div className="order-header">
            <h3>Don hang hien tai</h3>
            <span className={`order-status ${String(currentOrder.status || '').toLowerCase()}`}>
              {currentOrder.status === 'PAID' ? 'Da thanh toan' : 'Cho xu ly'}
            </span>
          </div>

          <div className="order-details">
            <div className="detail-row"><span>Goi:</span><strong>{currentOrder.plan_code}</strong></div>
            <div className="detail-row">
              <span>So tien:</span>
              <strong>{formatMoney(currentOrder.amount, currentOrder.currency || 'VND')}</strong>
            </div>
            <div className="detail-row"><span>Cong thanh toan:</span><strong>{currentOrder.provider}</strong></div>
            <div className="detail-row"><span>Ma don hang:</span><strong>{currentOrder.order_code}</strong></div>
          </div>

          {currentOrder.provider === 'MOCK' && currentOrder.status === 'PENDING' && checkout?.available && (
            <div className="order-actions">
              <button className="action-btn success-btn" onClick={() => mockSuccess().catch(() => {})} disabled={loading}>
                Thanh cong (test)
              </button>
              <button className="action-btn danger-btn" onClick={() => mockFail().catch(() => {})} disabled={loading}>
                That bai (test)
              </button>
            </div>
          )}

          {currentOrder.status === 'PAID' && (
            <Link className="action-btn success-btn" to="/subscription">Xem goi dang ky</Link>
          )}
        </div>
      )}

      {!isAuthenticated && (
        <div className="login-prompt">
          <p>Dang nhap de bat dau thanh toan</p>
          <Link className="login-link" to="/login">Dang nhap ngay</Link>
        </div>
      )}
    </div>
  );
}

export default Plans;
