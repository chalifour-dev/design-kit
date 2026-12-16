// Static module, served as-is from portal/public/scripts (no build step).
// Loads each live library tile preview in the portal's
// theme, and again when the theme changes. The frames load lazily, as they
// scroll into view. Without JavaScript a tile's stage stays empty.
const previews = document.querySelectorAll('[data-tile-preview]');
const illustrativeFrame = '[data-tile-preview][inert] iframe';
if (document.querySelector(illustrativeFrame)) {
    let lastFocused = document.activeElement;
    document.addEventListener('focusin', (event) => {
        lastFocused = event.target;
    });
    // A catalogue can call focus() during startup, before its load event.
    // Let the browser finish moving focus before checking where it landed.
    window.addEventListener('blur', () => {
        setTimeout(() => {
            if (document.activeElement?.matches(illustrativeFrame) && lastFocused?.isConnected)
                lastFocused.focus({ preventScroll: true });
        });
    });
}
function load(theme) {
    for (const preview of previews) {
        const urls = JSON.parse(preview.dataset.tilePreview ?? '{}');
        const url = urls[theme] ?? Object.values(urls).find(Boolean);
        const frame = preview.querySelector('iframe');
        if (!frame || !url || frame.getAttribute('src') === url)
            continue;
        // A Widgetbook URL differs between themes only in its fragment, which
        // would not reload the Flutter app; a fresh element always loads.
        const fresh = frame.cloneNode(false);
        if (preview.hasAttribute('inert')) {
            fresh.addEventListener('load', () => {
                // Inertness on the host does not extend into the frame document.
                const root = fresh.contentDocument?.documentElement;
                if (root) root.inert = true;
            });
        }
        fresh.src = url;
        frame.replaceWith(fresh);
    }
}
load(document.documentElement.dataset.theme ?? 'light');
document.addEventListener('portal-theme', (e) => load(e.detail));
export {};
