import path from "node:path";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const layers = ["app", "views", "widgets", "features", "entities", "shared"];

function sliceParts(file) {
  const relative = path.relative(import.meta.dirname, file).split(path.sep);
  return relative[0] === "src" ? relative.slice(1) : relative;
}

const boundaries = {
  create(context) {
    const [layer, slice] = sliceParts(context.filename);
    function check(node) {
      const source = node.source?.value;
      if (typeof source !== "string") return;
      const target = source.startsWith("@/")
        ? path.resolve(import.meta.dirname, "src", source.slice(2))
        : source.startsWith(".") && path.resolve(path.dirname(context.filename), source);
      if (!target) return;
      const [to, name, ...internal] = sliceParts(target);
      if (!layers.includes(to)) return;
      if (layer === to && (layer === "app" || slice === name)) return;
      if (layers.indexOf(to) < layers.indexOf(layer) || (layer === to && layer !== "shared")) {
        context.report({ node, message: "FSD: нельзя импортировать соседний слайс или верхний слой." });
      } else if (internal.length) {
        context.report({ node, message: "FSD: импортируйте слайс через его публичный index.ts." });
      }
    }
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check, ImportExpression: check };
  },
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["{app,src}/**/*.{ts,tsx}"],
    plugins: { fsd: { rules: { boundaries } } },
    rules: { "fsd/boundaries": "error" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
