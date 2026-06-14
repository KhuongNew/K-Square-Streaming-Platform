require('dotenv').config();

const pool = require('../config/db');
const popularityService = require('../services/popularity.service');

async function main() {
  try {
    const result = await popularityService.aggregate();
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === 'COMPLETED' ? 0 : 2;
  } catch (error) {
    console.error(`[popularity] one-off aggregation failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main();
