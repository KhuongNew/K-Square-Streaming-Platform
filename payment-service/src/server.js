require('dotenv').config();

const app = require('./app');

const port = Number(process.env.PORT || 4003);

app.listen(port, () => {
  console.log(`payment-service listening on port ${port}`);
});
