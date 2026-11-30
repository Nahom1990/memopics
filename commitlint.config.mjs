/** @type {import("@commitlint/types").UserConfig} */
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "header-max-length": [2, "always", 100],
    "scope-enum": [
      1,
      "always",
      [
        "web",
        "api",
        "worker",
        "ai",
        "ui",
        "config",
        "document",
        "layout",
        "pricing",
        "infra",
        "docs",
        "ci",
        "repo",
      ],
    ],
  },
};
