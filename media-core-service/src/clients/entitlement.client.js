function enabled() {
  return String(process.env.ENTITLEMENT_CHECK_ENABLED || 'true').toLowerCase() === 'true';
}

function config() {
  const baseUrl = String(
    process.env.PAYMENT_SERVICE_URL || 'http://localhost:4003'
  ).replace(/\/+$/, '');
  const timeoutMs = Number(process.env.ENTITLEMENT_CHECK_TIMEOUT_MS || 3000);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('ENTITLEMENT_CHECK_TIMEOUT_MS must be a positive number');
  }
  return { baseUrl, timeoutMs };
}

async function getCurrentUserEntitlements(user) {
  if (!enabled()) {
    const error = new Error('Subscription entitlement checks are disabled');
    error.code = 'ENTITLEMENT_CHECK_DISABLED';
    throw error;
  }

  const { baseUrl, timeoutMs } = config();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/api/payment/users/me/entitlements`, {
      headers: {
        'x-user-id': String(user.id),
        'x-user-email': user.email,
        'x-user-roles': user.roles.join(','),
        'x-gateway-auth': 'true',
        'x-auth-context-secret': process.env.AUTH_CONTEXT_HEADER_SECRET
          || 'dev_gateway_internal_secret'
      },
      signal: controller.signal
    });
    const body = await response.json();
    if (!response.ok) {
      const error = new Error(
        body?.error?.message || `Payment service returned ${response.status}`
      );
      error.code = body?.error?.code || 'ENTITLEMENT_CHECK_FAILED';
      error.statusCode = response.status;
      throw error;
    }
    return body?.data?.entitlements || { premium: false };
  } catch (error) {
    if (error.name === 'AbortError') {
      const timeoutError = new Error('Subscription entitlement check timed out');
      timeoutError.code = 'ENTITLEMENT_CHECK_TIMEOUT';
      throw timeoutError;
    }
    if (error.code) throw error;
    const unavailable = new Error('Payment entitlement service is unavailable');
    unavailable.code = 'ENTITLEMENT_SERVICE_UNAVAILABLE';
    throw unavailable;
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  getCurrentUserEntitlements
};
