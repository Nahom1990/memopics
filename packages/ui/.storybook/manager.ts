import { addons } from "storybook/manager-api";
import { create } from "storybook/theming/create";

addons.setConfig({
  theme: create({
    base: "light",
    brandTitle: "Luma UI",
    brandUrl: "https://luma.com.et",
    colorPrimary: "#8a4b2f",
    colorSecondary: "#8a4b2f",
  }),
});
