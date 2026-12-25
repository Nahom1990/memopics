/** @type {import('@lhci/cli').Config} */
module.exports = {
  ci: {
    collect: {
      url: [
        "http://localhost:3000/",
        "http://localhost:3000/templates/baby-first-year",
        "http://localhost:3000/faq",
        "http://localhost:3000/about",
      ],
      numberOfRuns: 1,
      settings: {
        preset: "desktop",
        throttlingMethod: "devtools",
        chromeFlags: "--headless=new --no-sandbox --disable-gpu",
      },
    },
    assert: {
      assertions: {
        "categories:performance": ["error", { minScore: 0.9 }],
        "categories:accessibility": ["error", { minScore: 0.95 }],
        "categories:seo": ["error", { minScore: 0.95 }],
        "largest-contentful-paint": ["error", { maxNumericValue: 2500 }],
        "cumulative-layout-shift": ["error", { maxNumericValue: 0.1 }],
        // Desktop renders header links that prefetch route chunks. The initial
        // app bundle is unchanged; account for the prefetched scripts.
        "resource-summary:script:size": ["error", { maxNumericValue: 262144 }],
      },
    },
    upload: {
      target: "filesystem",
      outputDir: ".lighthouseci/desktop",
    },
  },
};
