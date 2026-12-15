# design-kit

## UI work

Any change to how something looks (`portal/`, templates that render UI, the
example apps) follows [DESIGN.md](DESIGN.md). Read it before writing CSS.

- Use the desktop density scale in DESIGN.md. Don't use touch sizes (17px text, 44px controls) outside `@media (pointer: coarse)`.
- When modelling a page on a reference site, measure the reference's computed font sizes, weights and control heights, and copy those numbers. Don't estimate them from a screenshot.
- Before finishing, review the result with the `web-design-guidelines` and `refactoring-ui` skills (or `impeccable` for a larger redesign). Fix what they find, or say why you didn't.
- Look at screenshots at 1280px and 390px before calling a visual change done.

## Tests

- `pnpm test` runs everything. Portal only: `pnpm test:portal`. It builds the example portal and checks axe, layout overflow and the density rules in DESIGN.md.
- Browser tests need Playwright's Chromium.
