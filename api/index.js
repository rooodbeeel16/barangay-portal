// Vercel function: serves the whole Express API (see the rewrite in vercel.json)
module.exports = require('../backend/dist/index').default;
