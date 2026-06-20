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
  if (interval === 'YEAR' || interval === 'YEARLY' || code.includes('YEAR')) return '/năm';
  if (interval === 'NONE' || code === 'FREE') return '';
  return '/tháng';
}

function displayFeature(feature) {
  const labels = {
    PUBLIC_MEDIA: 'Nghe nội dung công khai',
    PREMIUM_MEDIA: 'Mở khóa nội dung Premium',
    AI_LYRICS_METADATA: 'Lời bài hát đồng bộ theo thời gian'
  };
  return labels[feature] || labelFromEnum(feature);
}

function displayPlanName(plan) {
  const code = String(plan.code || '').toUpperCase();
  if (code === 'FREE') return 'Miễn phí';
  if (code.includes('YEAR')) return 'Premium năm';
  if (code.includes('PREMIUM')) return 'Premium tháng';
  return plan.name;
}

function displayPlanDescription(plan) {
  const code = String(plan.code || '').toUpperCase();
  if (code === 'FREE') return 'Nghe các nội dung công khai của K-Square.';
  if (code.includes('YEAR')) return 'Truy cập Premium trong 365 ngày, thanh toán bằng VNPay.';
  if (code.includes('PREMIUM')) return 'Truy cập Premium trong 30 ngày, thanh toán bằng VNPay.';
  return plan.description || 'Chưa có mô tả.';
}

function isPremiumCode(code) {
  return String(code || '').toUpperCase().startsWith('PREMIUM');
}

function Plans() {
  const navigate = useNavigate();
  const [showProviderSelector, setShowProviderSelector] = useState(false);
  const [selectedPlanForCheckout, setSelectedPlanForCheckout] = useState(null);

  const accessToken = useAuthStore((state) => state.accessToken);
  const authUser = useAuthStore((state) => state.user);
  const isAuthenticated = Boolean(accessToken && authUser);
  const plans = usePaymentStore((state) => state.plans);
  const currentSubscription = usePaymentStore((state) => state.currentSubscription);
  const currentOrder = usePaymentStore((state) => state.currentOrder);
  const checkout = usePaymentStore((state) => state.checkout);
  const checkoutProvider = usePaymentStore((state) => state.checkoutProvider);
  const checkoutError = usePaymentStore((state) => state.checkoutError);
  const isCreatingCheckout = usePaymentStore((state) => state.isCreatingCheckout);
  const loading = usePaymentStore((state) => state.loading);
  const error = usePaymentStore((state) => state.error);
  const resultMessage = usePaymentStore((state) => state.resultMessage);
  const loadPlans = usePaymentStore((state) => state.loadPlans);
  const loadSubscription = usePaymentStore((state) => state.loadSubscription);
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

    if (isAuthenticated) {
      loadSubscription().catch(() => {});
    } else {
      clearUserPaymentState();
    }
    return clearFeedback;
  }, [clearFeedback, clearUserPaymentState, isAuthenticated, loadPlans, loadSubscription, selectPlan]);

  const handleUpgradeClick = (plan) => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    setSelectedPlanForCheckout(plan);
    setShowProviderSelector(true);
  };

  const activePlanCode = String(currentSubscription?.plan_code || '').toUpperCase();
  const hasActivePremium = currentSubscription?.status === 'ACTIVE' && isPremiumCode(activePlanCode);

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
        <h1 className="plans-title">Chọn gói dịch vụ</h1>
        <p className="plans-subtitle">Mở khóa thư viện nhạc Premium và lời bài hát đồng bộ với VNPay.</p>
      </div>

      {loading && plans.length === 0 && <LoadingState label="Đang tải gói dịch vụ..." />}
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
              const isOwnedPlan =
                hasActivePremium
                && (
                  activePlanCode === code
                  || (activePlanCode === 'PREMIUM' && isPremiumMonth)
                );
              const isCurrent = isOwnedPlan || (!hasActivePremium && isFree);
              const actionLabel = isOwnedPlan
                ? 'Đang sở hữu'
                : isCurrent
                  ? 'Gói hiện tại'
                  : isPremium
                    ? hasActivePremium ? 'Đổi gói' : 'Nâng cấp ngay'
                    : 'Chọn';

              return (
                <div
                  key={plan.id}
                  className={`plan-card-wrapper ${isPremium ? 'premium' : ''} ${isPremiumYear ? 'premium-year' : ''}`}
                >
                  {isPremiumMonth && <div className="popular-badge">PHỔ BIẾN</div>}
                  {isPremiumYear && <div className="popular-badge super-deal-badge">TIẾT KIỆM</div>}

                  <div className={`plan-card ${isPremium ? 'premium-card' : 'free-card'}`}>
                    <div className="plan-card-header">
                      <h2 className="plan-name">{displayPlanName(plan)}</h2>
                      <p className="plan-description">{displayPlanDescription(plan)}</p>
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
                      {actionLabel}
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
                        <li className="feature-item">Chưa có thông tin tính năng</li>
                      )}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="compare-plans-section">
            <h2 className="compare-title">So sánh gói dịch vụ</h2>
            <div className="table-wrapper">
              <table className="compare-table">
                <thead>
                  <tr>
                    <th className="features-col">Tính năng</th>
                    <th className="plan-col">Gói miễn phí</th>
                    <th className="plan-col premium-col">Gói Premium</th>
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
                        <td className="plan-cell">{freeFeatures.includes(feature) ? 'Có' : '-'}</td>
                        <td className="plan-cell premium-col">{premiumFeatures.includes(feature) ? 'Có' : '-'}</td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
            <p className="cancellation-notice">
              Thanh toán qua VNPay sandbox bằng VND. Gói dịch vụ được đồng bộ từ backend.
            </p>
          </div>
        </>
      )}

      {showProviderSelector && (
        <div className="modal-overlay" onClick={() => setShowProviderSelector(false)}>
          <div className="payment-modal" onClick={(event) => event.stopPropagation()}>
            <h2>Chọn cổng thanh toán</h2>
            <p>Chọn phương thức thanh toán để tiếp tục nâng cấp.</p>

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
                  <small>Thanh toán giả lập trong môi trường dev</small>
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
                  <small>Thanh toán sandbox bằng tiền Việt Nam</small>
                </span>
              </label>
            </div>

            <div className="modal-actions">
              <button className="modal-btn cancel-btn" onClick={() => setShowProviderSelector(false)}>
                Hủy
              </button>
              <button
                className="modal-btn confirm-btn"
                onClick={handleConfirmPayment}
                disabled={isCreatingCheckout}
              >
                {isCreatingCheckout ? 'Đang xử lý...' : 'Tiếp tục'}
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
            <h3>Đơn hàng hiện tại</h3>
            <span className={`order-status ${String(currentOrder.status || '').toLowerCase()}`}>
              {currentOrder.status === 'PAID' ? 'Đã thanh toán' : 'Chờ xử lý'}
            </span>
          </div>

          <div className="order-details">
            <div className="detail-row"><span>Gói:</span><strong>{currentOrder.plan_code}</strong></div>
            <div className="detail-row">
              <span>Số tiền:</span>
              <strong>{formatMoney(currentOrder.amount, currentOrder.currency || 'VND')}</strong>
            </div>
            <div className="detail-row"><span>Cổng thanh toán:</span><strong>{currentOrder.provider}</strong></div>
            <div className="detail-row"><span>Mã đơn hàng:</span><strong>{currentOrder.order_code}</strong></div>
          </div>

          {currentOrder.provider === 'MOCK' && currentOrder.status === 'PENDING' && checkout?.available && (
            <div className="order-actions">
              <button className="action-btn success-btn" onClick={() => mockSuccess().catch(() => {})} disabled={loading}>
                Thành công (test)
              </button>
              <button className="action-btn danger-btn" onClick={() => mockFail().catch(() => {})} disabled={loading}>
                Thất bại (test)
              </button>
            </div>
          )}

          {currentOrder.status === 'PAID' && (
            <Link className="action-btn success-btn" to="/subscription">Xem gói đăng ký</Link>
          )}
        </div>
      )}

      {!isAuthenticated && (
        <div className="login-prompt">
          <p>Đăng nhập để bắt đầu thanh toán</p>
          <Link className="login-link" to="/login">Đăng nhập ngay</Link>
        </div>
      )}
    </div>
  );
}

export default Plans;
