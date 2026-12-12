// Static module, served as-is from portal/public/scripts (no build step).
// Header behaviour on every page: the theme toggle and the site search.
// Both are progressive: without JavaScript every page still reads, in dark.
document.documentElement.classList.add('js');
// The path the portal is served under (Page.astro sets it).
const BASE = document.documentElement.dataset.base ?? '';
// Theme. Remembered per browser; the component previews follow it too.
const THEME_KEY = 'portal-theme';
const toggle = document.querySelector('[data-theme-toggle]');
function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    if (toggle) {
        toggle.textContent = theme === 'dark' ? 'Light theme' : 'Dark theme';
        toggle.setAttribute('aria-pressed', String(theme === 'light'));
    }
    document.dispatchEvent(new CustomEvent('portal-theme', { detail: theme }));
}
let stored = null;
try {
    stored = localStorage.getItem(THEME_KEY);
}
catch { /* storage blocked */ }
const queryTheme = new URLSearchParams(location.search).get('theme');
applyTheme(queryTheme === 'light' || queryTheme === 'dark' ? queryTheme : stored === 'light' ? 'light' : 'dark');
toggle?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
        localStorage.setItem(THEME_KEY, next);
    }
    catch { /* storage blocked */ }
    applyTheme(next);
});
const input = document.querySelector('#site-search');
const list = document.querySelector('#site-search-results');
let entries = null;
let matches = [];
let active = -1;
async function load() {
    if (entries)
        return entries;
    const res = await fetch(`${BASE}/search.json`);
    entries = (await res.json());
    return entries;
}
function close() {
    if (!input || !list)
        return;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
}
function render() {
    if (!input || !list)
        return;
    list.replaceChildren();
    if (!matches.length) {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-disabled', 'true');
        li.textContent = 'No matches';
        list.append(li);
    }
    matches.forEach((entry, i) => {
        const li = document.createElement('li');
        li.id = `search-option-${i}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === active));
        const title = document.createElement('span');
        title.textContent = entry.title;
        const kind = document.createElement('span');
        kind.className = 'kind';
        kind.textContent = entry.kind;
        li.append(title, kind);
        li.addEventListener('mousedown', (e) => { e.preventDefault(); location.href = BASE + entry.href; });
        list.append(li);
    });
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0)
        input.setAttribute('aria-activedescendant', `search-option-${active}`);
    else
        input.removeAttribute('aria-activedescendant');
}
async function search() {
    if (!input)
        return;
    const q = input.value.trim().toLowerCase();
    if (!q) {
        close();
        return;
    }
    const all = await load();
    const words = q.split(/\s+/);
    matches = all
        .map((e) => {
        const title = e.title.toLowerCase();
        const hay = `${title} ${e.kind.toLowerCase()} ${e.terms.toLowerCase()}`;
        if (!words.every((w) => hay.includes(w)))
            return null;
        return { e, score: title.startsWith(q) ? 0 : title.includes(q) ? 1 : 2 };
    })
        .filter((m) => m !== null)
        .sort((a, b) => a.score - b.score)
        .slice(0, 12)
        .map((m) => m.e);
    active = matches.length ? 0 : -1;
    render();
}
input?.addEventListener('input', search);
input?.addEventListener('focus', () => { if (input.value.trim())
    search(); });
input?.addEventListener('blur', close);
input?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && matches.length) {
        e.preventDefault();
        active = (active + 1) % matches.length;
        render();
    }
    else if (e.key === 'ArrowUp' && matches.length) {
        e.preventDefault();
        active = (active - 1 + matches.length) % matches.length;
        render();
    }
    else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        location.href = BASE + matches[active].href;
    }
    else if (e.key === 'Escape') {
        if (input.value) {
            input.value = '';
        }
        close();
    }
});
document.addEventListener('keydown', (e) => {
    const target = e.target;
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !target.closest('input, textarea, select, [contenteditable]')) {
        e.preventDefault();
        input?.focus();
    }
});
export {};
