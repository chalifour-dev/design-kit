// The website's reference screens for the visual capture (`design visual`).
// Each is captured as a full page on a 390×844 phone and a 1440×900 desktop
// viewport, in every theme unless `themes` narrows it, and checked with axe.
// `interact(page)` may drive the page with Playwright and throw when
// something is wrong; it runs before the screenshot, on its own page.
//
// Component specimens are not listed here: each registry scenario on `web`
// renders from the specimen page (platforms.web.specimens), inside an element
// with `data-theme="<theme>"`, in an element with `data-scenario="<id>"`.
export const screens = [
  { id: 'screen/home', path: '/' },
];
