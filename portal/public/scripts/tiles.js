// Static module, served as-is from portal/public/scripts (no build step).
// Points each live library tile at its catalogue rendering in the portal's
// theme, and again when the theme changes. The frames load lazily, as they
// scroll into view. Without JavaScript a tile's stage stays empty.
const stages = [...document.querySelectorAll('[data-thumb]')];
function load(theme) {
    for (const stage of stages) {
        const urls = JSON.parse(stage.dataset.thumb ?? '{}');
        const url = urls[theme] ?? Object.values(urls).find(Boolean);
        const frame = stage.querySelector('iframe');
        if (!frame || !url || frame.getAttribute('src') === url)
            continue;
        // A Widgetbook URL differs between themes only in its fragment, which
        // would not reload the Flutter app; a fresh element always loads.
        const fresh = frame.cloneNode(false);
        fresh.src = url;
        frame.replaceWith(fresh);
    }
}
load(document.documentElement.dataset.theme ?? 'light');
document.addEventListener('portal-theme', (e) => load(e.detail));
export {};
