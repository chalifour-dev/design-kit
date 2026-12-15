// Static module, served as-is from portal/public/scripts (no build step).
const root = document.querySelector('[data-previews]');
if (root) {
    const scenarios = JSON.parse(root.dataset.scenarios ?? '{}');
    const links = [...document.querySelectorAll('[data-scenario-link]')];
    const themes = JSON.parse(root.dataset.themes);
    const tabs = [...root.querySelectorAll('[data-tab]')];
    const panels = [...root.querySelectorAll('.preview')];
    const labels = { embedded: 'embedded', 'not-built': 'not built', missing: 'not in catalogue', 'not-in-scenario': 'no scenario' };
    const params = new URLSearchParams(location.search);
    const requestedScenario = params.get('scenario');
    let id = Object.hasOwn(scenarios, requestedScenario) ? requestedScenario : links[0].dataset.scenarioLink;
    const portalTheme = document.documentElement.dataset.theme;
    const requestedTheme = params.get('preview-theme');
    let theme = themes.includes(requestedTheme) ? requestedTheme : themes.includes(portalTheme) ? portalTheme : themes[0];
    const render = () => {
        for (const link of links) {
            if (link.dataset.scenarioLink === id)
                link.setAttribute('aria-current', 'true');
            else
                link.removeAttribute('aria-current');
        }
        for (const panel of panels) {
            const platform = panel.dataset.platform;
            const preview = scenarios[id][platform];
            const url = preview.urls[theme];
            let frame = panel.querySelector('iframe');
            // A Widgetbook URL differs from the last only in its fragment, which
            // would not reload the Flutter app; a fresh element always loads.
            if (preview.state === 'embedded' && url && frame.getAttribute('src') !== url) {
                const fresh = frame.cloneNode(false);
                fresh.removeAttribute('src');
                frame.replaceWith(fresh);
                frame = fresh;
            }
            const open = panel.querySelector('[data-open-link]');
            panel.querySelector('[data-state-label]').textContent = labels[preview.state];
            panel.querySelector('[data-state-label]').className = `status status--${preview.state}`;
            const embedded = preview.state === 'embedded' && url;
            frame.hidden = !embedded;
            open.hidden = !embedded;
            if (embedded) {
                if (frame.getAttribute('src') !== url)
                    frame.src = url;
                open.href = url;
                frame.title = `${panel.querySelector('h3')?.textContent ?? platform} rendering of ${id}`;
            }
            else {
                frame.removeAttribute('src');
            }
            for (const empty of panel.querySelectorAll('[data-empty]'))
                empty.hidden = empty.dataset.empty !== preview.state;
            const text = panel.querySelector('[data-not-in-scenario-text]');
            if (text && preview.state === 'not-in-scenario') {
                text.textContent = `The registry does not list ${id} for this platform.`;
            }
        }
        const url = new URL(location.href);
        url.searchParams.set('scenario', id);
        url.searchParams.set('preview-theme', theme);
        history.replaceState(null, '', url);
    };
    const selectTab = (tab, focus = false) => {
        for (const t of tabs) {
            const on = t === tab;
            t.setAttribute('aria-selected', String(on));
            t.tabIndex = on ? 0 : -1;
            const panel = root.querySelector(`#preview-${t.dataset.tab}`);
            if (panel)
                panel.toggleAttribute('data-tab-hidden', !on);
        }
        if (focus)
            tab.focus();
    };
    tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => selectTab(tab));
        tab.addEventListener('keydown', (e) => {
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (step) {
                e.preventDefault();
                selectTab(tabs[(i + step + tabs.length) % tabs.length], true);
            }
            else if (e.key === 'Home') {
                e.preventDefault();
                selectTab(tabs[0], true);
            }
            else if (e.key === 'End') {
                e.preventDefault();
                selectTab(tabs[tabs.length - 1], true);
            }
        });
    });
    if (tabs[0])
        selectTab(tabs[0]);
    // The portal's theme switch carries the previews with it.
    document.addEventListener('portal-theme', (e) => {
        if (themes.includes(e.detail) && theme !== e.detail) {
            theme = e.detail;
            render();
        }
    });
    for (const link of links) {
        link.addEventListener('click', (e) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
                return;
            e.preventDefault();
            id = link.dataset.scenarioLink;
            render();
        });
    }
    render();
}
export {};
