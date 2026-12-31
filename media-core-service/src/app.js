require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const mediaRoutes = require('./routes/media.routes');
const discoverRoutes = require('./routes/discover.routes');
const recommendationRoutes = require('./routes/recommendation.routes');
const popularityRoutes = require('./routes/popularity.routes');
const userLibraryRoutes = require('./routes/userLibrary.routes');
const artistAlbumRoutes = require('./routes/artistAlbum.routes');
const mediaAiRoutes = require('./routes/mediaAi.routes');
const mediaFileRoutes = require('./routes/mediaFile.routes');
const adminRoutes = require('./routes/admin.routes');
const adminAiModelsRoutes = require('./routes/adminAiModels.routes');
const internalAiRoutes = require('./routes/internalAi.routes');
const { errorHandler, notFoundHandler } = require('./middlewares/error.middleware');
const { storageDriver } = require('./config/storage');

const app = express();

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false
}));
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'media-core-service',
    storageDriver,
    timestamp: new Date().toISOString()
  });
});

app.use('/api/media', recommendationRoutes);
app.use('/api/media', popularityRoutes);
app.use('/api/media', userLibraryRoutes);
app.use('/api/media', artistAlbumRoutes);
app.use('/api/media', discoverRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/media', mediaAiRoutes);
app.use('/api/media', mediaFileRoutes);
app.use('/api/admin', adminAiModelsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/internal', internalAiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
