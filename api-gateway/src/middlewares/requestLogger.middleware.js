const morgan = require('morgan');

function requestLogger() {
  const format = process.env.NODE_ENV === 'production' ? 'combined' : 'dev';
  return morgan(format);
}

module.exports = requestLogger;
