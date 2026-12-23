const path = require("path");

const ALL_LOCALES = /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.c?js$/;
const APP_LOCALES = path.resolve(__dirname, "../shared/lib/zod/locales.ts");

const withZodLocales = (resolveRequest) => (context, moduleName, platform) => {
  const resolve = resolveRequest ?? context.resolveRequest;
  const resolution = resolve(context, moduleName, platform);

  return ALL_LOCALES.test(resolution.filePath ?? "")
    ? { type: "sourceFile", filePath: APP_LOCALES }
    : resolution;
};

module.exports = { withZodLocales };
