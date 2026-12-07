// "server-only" is supplied by Next.js, not installed: outside Next it is an empty module.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require("node:module");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === "server-only" ? __filename : resolve.call(this, request, ...rest);
};
