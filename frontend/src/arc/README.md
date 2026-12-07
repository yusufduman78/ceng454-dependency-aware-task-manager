# Arc components

These components come from [Arc](https://github.com/kuratlielia/arc-library) at commit [`8302b52`](https://github.com/kuratlielia/arc-library/tree/8302b52ed9dc79ae7ca699b158a98dfdf09656f7/registry), under the MIT license in [LICENSE](LICENSE).

| File | Source |
| --- | --- |
| `motion-tokens.ts` | `registry/motion-tokens.ts` |
| `animated-counter.tsx`, `.module.css` | `registry/components/animated-counter/` |
| `gauge.tsx`, `.module.css` | `registry/components/gauge/` |
| `donut-chart.tsx`, `.module.css` | `registry/components/donut-chart/` |

The only change to the copied files is the import path of `motion-tokens`. Vite compiles the TypeScript without type checking, and ESLint covers only the app's own `.js` and `.jsx` files.

[`tokens.css`](tokens.css) is ours. It maps the design tokens these components read to the app's Bootstrap palette.
