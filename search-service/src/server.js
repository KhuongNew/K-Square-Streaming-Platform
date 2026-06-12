require('dotenv').config();

const app = require('./app');

const port = Number(process.env.PORT || 4004);

app.listen(port, () => {
  console.log(`search-service listening on port ${port}`);
});
