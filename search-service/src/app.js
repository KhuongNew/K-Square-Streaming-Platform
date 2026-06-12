require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const searchRoutes = require('./routes/search.routes');
const { errorHandler, notFoundHandler } = require('./middlewares/error.middleware');

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'search-service',
    timestamp: new Date().toISOString()
  });
});

app.use('/api/search', searchRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
