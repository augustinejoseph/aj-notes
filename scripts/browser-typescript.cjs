// Browser fixtures load the same TypeScript ledger validation as the app (Node 24).
const libURL = require("node:url").pathToFileURL(
  require("node:path").resolve(__dirname, "../lib") + "/",
).href;
require("node:module").registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith(".") &&
      context.parentURL?.startsWith(libURL) &&
      !/\.[cm]?[jt]s$/.test(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});
