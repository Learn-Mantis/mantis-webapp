// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// sql.js (used to read Anki .apkg files) has Node-only branches that require
// fs / crypto. They never run in the app, so resolve them to empty modules.
const NODE_ONLY = new Set(['fs', 'crypto', 'path', 'node:fs', 'node:crypto', 'node:path']);
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (NODE_ONLY.has(moduleName)) return { type: 'empty' };
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
