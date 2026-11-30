import type { Preview } from "@storybook/react-vite";

import "../src/styles.css";

const preview: Preview = {
  parameters: {
    layout: "centered",
    a11y: {
      test: "todo",
    },
    backgrounds: {
      default: "surface",
      values: [
        { name: "surface", value: "#fffdfb" },
        { name: "muted", value: "#f7f2ec" },
        { name: "inverse", value: "#1c1917" },
      ],
    },
  },
};

export default preview;
