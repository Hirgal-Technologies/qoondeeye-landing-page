import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/**", "assets/**", "gradient-wave.js"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["api/**/*.ts", "tests/**/*.ts"],
    languageOptions: { globals: { process: "readonly", crypto: "readonly" } }
  }
);
