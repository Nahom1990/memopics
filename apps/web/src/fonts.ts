import localFont from "next/font/local";

export const fraunces = localFont({
  src: "./fonts/Fraunces-Variable.ttf",
  variable: "--font-fraunces",
  display: "swap",
  weight: "100 900",
  preload: true,
});

export const manrope = localFont({
  src: "./fonts/Manrope-Variable.ttf",
  variable: "--font-manrope",
  display: "swap",
  weight: "200 800",
  preload: true,
});

export const notoSansEthiopic = localFont({
  src: "./fonts/NotoSansEthiopic-Variable.ttf",
  variable: "--font-noto-sans-ethiopic",
  display: "swap",
  weight: "100 900",
  preload: false,
});

export const notoSerifEthiopic = localFont({
  src: "./fonts/NotoSerifEthiopic-Variable.ttf",
  variable: "--font-noto-serif-ethiopic",
  display: "swap",
  weight: "100 900",
  preload: false,
});
