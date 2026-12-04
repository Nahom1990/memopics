# Worker image fixtures

`example.heic` is the small HEIC landscape example shipped with the
[libheif project](https://github.com/strukturag/libheif) examples. It contains no
people and is used only to exercise the HEIC fallback decoder. The other worker
fixtures (JPEG, rotated JPEG, truncated/corrupt data, wrong-extension PNG,
huge-pixel image and near-duplicate pairs) are generated at test time with
`sharp` and `node:crypto`, so they contain no personal data.
