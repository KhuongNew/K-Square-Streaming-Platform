const PROVIDERS = ['MOCK', 'VNPAY', 'MOMO'];

function createValidationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function validatePositiveId(value, field) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createValidationError(`${field} must be a positive integer`);
  }
  return id;
}

function validateCreateOrderPayload(payload, authenticatedUserId) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createValidationError('Request body must be a JSON object');
  }

  const userId = validatePositiveId(authenticatedUserId, 'authenticated user id');
  if (typeof payload.planCode !== 'string' || !payload.planCode.trim()) {
    throw createValidationError('planCode is required');
  }

  const planCode = payload.planCode.trim().toUpperCase();
  if (planCode.length > 50) {
    throw createValidationError('planCode must be 50 characters or fewer');
  }

  const provider = payload.provider === undefined
    ? 'MOCK'
    : String(payload.provider).trim().toUpperCase();

  if (!PROVIDERS.includes(provider)) {
    throw createValidationError(`provider must be one of: ${PROVIDERS.join(', ')}`);
  }

  return {
    userId,
    planCode,
    provider
  };
}

module.exports = {
  validateOrderId: (value) => validatePositiveId(value, 'order id'),
  validateUserId: (value) => validatePositiveId(value, 'userId'),
  validateCreateOrderPayload
};
