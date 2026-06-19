import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import ErrorState from '../components/ErrorState';
import LoadingState from '../components/LoadingState';
import useAuthStore from '../store/authStore';
import usePaymentStore from '../store/paymentStore';
import { formatMoney, labelFromEnum } from '../utils/formatters';
import '../assets/css/plans.css';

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
  const navigate = useNavigate();
  const [showProviderSelector, setShowProviderSelector] = useState(false);
  const [selectedPlanForCheckout, setSelectedPlanForCheckout] = useState(null);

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
    loadPlans().then((loadedPlans) => {
      // Auto-select Free plan as current
      if (loadedPlans && loadedPlans.length > 0) {
        const freePlan = loadedPlans.find(p => p.code === 'FREE');
        if (freePlan) {
          selectPlan(freePlan);
        }
      }
    }).catch(() => {});
    if (!isAuthenticated) {
      clearUserPaymentState();
    }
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
      {/* Header Section */}
      <div className="plans-header">
        <h1 className="plans-title">Chọn Gói Dịch Vụ</h1>
        <p className="plans-subtitle">Mở khóa thế giới âm nhạc theo cách của bạn.</p>
      </div>

      {/* Loading & Error States */}
      {loading && plans.length === 0 && <LoadingState label="Đang tải gói dịch vụ..." />}
      {!loading && error && plans.length === 0 && (
        <ErrorState error={error} onRetry={() => loadPlans().catch(() => {})} />
      )}

      {/* Plans Cards Section */}
      {plans.length > 0 && (
        <>
          <div className="plans-cards-section">
            {plans.map((plan) => {
              const features = parseFeatures(plan.features_json);
              const isPremium = plan.code?.includes('PREMIUM');
              const isPremiumYear = plan.code === 'PREMIUM_YEAR';
              const isPremiumMonth = plan.code === 'PREMIUM';
              const isFree = plan.code === 'FREE';
              const isCurrent = isFree || currentOrder?.plan_code === plan.code;
              
              // Xác định chu kỳ hiển thị dựa trên billing_interval hoặc code
              const periodText = plan.billing_interval === 'YEARLY' || plan.code?.includes('YEAR') ? '/năm' : '/tháng';

              return (
                <div
                  key={plan.id}
                  className={`plan-card-wrapper ${isPremium ? 'premium' : ''} ${isPremiumYear ? 'premium-year' : ''}`}
                >
                  {/* Hiển thị tag tương ứng với từng loại gói Premium */}
                  {isPremiumMonth && <div className="popular-badge">PHỔ BIẾN</div>}
                  {isPremiumYear && <div className="popular-badge super-deal-badge">SIÊU ƯU ĐÃI</div>}
                  
                  <div className={`plan-card ${isPremium ? 'premium-card' : 'free-card'}`}>
                    {/* Plan Header */}
                    <div className="plan-card-header">
                      <h2 className="plan-name">{plan.name}</h2>
                      <p className="plan-description">{plan.description || 'No description'}</p>
                    </div>

                    {/* Plan Price */}
                    <div className="plan-price-section">
                      <div className="plan-price">
                        <span className="currency">$</span>
                        <span className="amount">
                          {(plan.price / 100).toFixed(2)}
                        </span>
                        <span className="period">{periodText}</span>
                      </div>
                    </div>

                    {/* Plan Action Button */}
                    <button
                      className={`plan-action-btn ${isPremium ? 'premium-btn' : 'current-btn'}`}
                      onClick={() => handleUpgradeClick(plan)}
                      disabled={isCurrent || !isAuthenticated || isCreatingCheckout}
                    >
                      {isCurrent ? 'Gói Hiện Tại' : isPremium ? 'Nâng Cấp Ngay' : 'Chọn'}
                    </button>

                    {/* Features List */}
                    <ul className="plan-features">
                      {features.length > 0 ? (
                        features.map((feature, idx) => (
                          <li key={idx} className="feature-item">
                            <svg className="feature-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                              {isPremium ? (
                                <path d="M20 6L9 17l-5-5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                              ) : (
                                <circle cx="12" cy="12" r="1" fill="currentColor" />
                              )}
                            </svg>
                            <span>{feature}</span>
                          </li>
                        ))
                      ) : (
                        <li className="feature-item">
                          <span>Không có thông tin tính năng</span>
                        </li>
                      )}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Comparison Table Section */}
          <div className="compare-plans-section">
            <h2 className="compare-title">So Sánh Gói Dịch Vụ</h2>
            <div className="table-wrapper">
              <table className="compare-table">
                <thead>
                  <tr>
                    <th className="features-col">TÍNH NĂNG</th>
                    <th className="plan-col">GÓI MIỄN PHÍ</th>
                    <th className="plan-col premium-col">GÓI PREMIUM</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.length >= 2 && (() => {
                    const freePlan = plans.find(p => p.code === 'FREE' || !p.code?.includes('PREMIUM'));
                    const premiumPlan = plans.find(p => p.code === 'PREMIUM' || p.code?.includes('PREMIUM'));
                    const freeFeatures = parseFeatures(freePlan?.features_json || []);
                    const premiumFeatures = parseFeatures(premiumPlan?.features_json || []);
                    const allFeatures = [...new Set([...freeFeatures, ...premiumFeatures])];

                    return allFeatures.map((feature, idx) => (
                      <tr key={idx}>
                        <td className="features-col">{feature}</td>
                        <td className="plan-cell">
                          {freeFeatures.includes(feature) ? (
                            <svg className="check-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                              <path d="M20 6L9 17l-5-5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : (
                            <svg className="x-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                              <path d="M18 6L6 18M6 6l12 12" strokeWidth="2" strokeLinecap="round" />
                            </svg>
                          )}
                        </td>
                        <td className="plan-cell premium-col">
                          {premiumFeatures.includes(feature) ? (
                            <svg className="check-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                              <path d="M20 6L9 17l-5-5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : (
                            <svg className="x-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                              <path d="M18 6L6 18M6 6l12 12" strokeWidth="2" strokeLinecap="round" />
                            </svg>
                          )}
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>

            {/* Cancellation Notice */}
            <p className="cancellation-notice">
              Bạn có thể hủy bất kỳ lúc nào. Không có phí ẩn.
            </p>
          </div>
        </>
      )}

      {/* Payment Provider Selector Modal */}
      {showProviderSelector && (
        <div className="modal-overlay" onClick={() => setShowProviderSelector(false)}>
          <div className="payment-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Chọn Cổng Thanh Toán</h2>
            <p>Vui lòng chọn phương thức thanh toán ưa thích của bạn</p>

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
                  <small>Để test trong môi trường phát triển</small>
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
                  <small>Thanh toán thực tế (yêu cầu cấu hình backend)</small>
                </span>
              </label>
            </div>

            <div className="modal-actions">
              <button
                className="modal-btn cancel-btn"
                onClick={() => setShowProviderSelector(false)}
              >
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

      {/* Error Messages */}
      {checkoutError && (
        <div className="error-banner" role="alert">
          <strong>{checkoutError.code || 'VNPAY_UNAVAILABLE'}</strong>
          <p>{checkoutError.message}</p>
        </div>
      )}

      {resultMessage && (
        <div className="success-banner" role="status">
          {resultMessage}
        </div>
      )}

      {/* Current Order Section */}
      {currentOrder && (
        <div className="current-order-section">
          <div className="order-header">
            <h3>Đơn Hàng Hiện Tại</h3>
            <span className={`order-status ${currentOrder.status.toLowerCase()}`}>
              {currentOrder.status === 'PAID' ? 'Đã Thanh Toán' : 'Chờ Xử Lý'}
            </span>
          </div>

          <div className="order-details">
            <div className="detail-row">
              <span>Gói:</span>
              <strong>{currentOrder.plan_code}</strong>
            </div>
            <div className="detail-row">
              <span>Số Tiền:</span>
              <strong>${(currentOrder.amount / 100).toFixed(2)} {currentOrder.currency}</strong>
            </div>
            <div className="detail-row">
              <span>Cổng Thanh Toán:</span>
              <strong>{currentOrder.provider}</strong>
            </div>
            <div className="detail-row">
              <span>Mã Đơn Hàng:</span>
              <strong>{currentOrder.order_code}</strong>
            </div>
          </div>

          {currentOrder.provider === 'MOCK' && currentOrder.status === 'PENDING' && checkout?.available && (
            <div className="order-actions">
              <button
                className="action-btn success-btn"
                onClick={() => mockSuccess().catch(() => {})}
                disabled={loading}
              >
                Thành Công (Test)
              </button>
              <button
                className="action-btn danger-btn"
                onClick={() => mockFail().catch(() => {})}
                disabled={loading}
              >
                Thất Bại (Test)
              </button>
            </div>
          )}

          {currentOrder.status === 'PAID' && (
            <Link className="action-btn success-btn" to="/subscription">
              Xem Đăng Ký
            </Link>
          )}
        </div>
      )}

      {/* Not Authenticated Message */}
      {!isAuthenticated && (
        <div className="login-prompt">
          <p>Đăng nhập để bắt đầu thanh toán</p>
          <Link className="login-link" to="/login">Đăng Nhập Ngay</Link>
        </div>
      )}
    </div>
  );
}

export default Plans;
