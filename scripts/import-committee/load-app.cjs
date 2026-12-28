/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS on purpose: it hooks require() */
// Lets a plain Node script require the app's server modules (src/**/*.ts, "@/…"),
// so the import draws ID cards with exactly the code the site uses.
const { readFileSync, existsSync } = require("node:fs");
const { join, resolve } = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const ROOT = resolve(__dirname, "../..");
const EMPTY = join(__dirname, "empty.cjs");

const original = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "server-only") return EMPTY; // only guards against client bundles
  if (request.startsWith("@/")) {
    const base = join(ROOT, "src", request.slice(2));
    const file = [".ts", ".tsx", "/index.ts"].map((x) => base + x).find((f) => existsSync(f));
    if (file) return file;
  }
  return original.call(this, request, ...rest);
};
for (const ext of [".ts", ".tsx"]) {
  Module._extensions[ext] = (mod, file) => {
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    mod._compile(outputText, file);
  };
}
/** loadApp("@/lib/id-card-server") */
module.exports.loadApp = (id) => require(id);
