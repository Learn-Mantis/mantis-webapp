// app.json holds the config; this only adds the sub-path the web app is served
// from (GitHub Pages: /mantis-webapp). Empty for a domain of its own.
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, ...(process.env.EXPO_BASE_URL ? { baseUrl: process.env.EXPO_BASE_URL } : {}) },
});
