require('dotenv').config();

const app = require('./app');

const port = Number(process.env.PORT || 4002);

app.listen(port, () => {
  console.log(`media-core-service listening on port ${port}`);
});
