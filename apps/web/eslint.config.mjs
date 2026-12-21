import { defineConfig } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

export default defineConfig([
  ...next,
  ...ts,
  // Les textes français sont pleins d'apostrophes droites, lisibles telles quelles en JSX.
  { rules: { "react/no-unescaped-entities": "off" } },
]);
