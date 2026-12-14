require('dotenv').config();

const app = require('./app');
const pool = require('./config/db');
const popularityScheduler = require('./services/popularityScheduler.service');
const aiModelService = require('./services/aiModel.service');

const port = Number(process.env.PORT || 4002);

const server = app.listen(port, () => {
  console.log(`media-core-service listening on port ${port}`);
  popularityScheduler.start();
  void aiModelService.syncActiveModelOnBoot();
});

async function shutdown(signal) {
  console.log(`media-core-service received ${signal}; shutting down`);
  popularityScheduler.stop();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
