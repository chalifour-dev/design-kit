// Static module, served as-is from portal/public/scripts (no build step).
// Header behaviour on every page: the theme toggle and the site search.
// Both are progressive: without JavaScript every page still reads, in light.
document.documentElement.classList.add('js');
// The path the portal is served under (Page.astro sets it).
const BASE = document.documentElement.dataset.base ?? '';
// Theme. Remembered per browser; the component previews follow it too.
const THEME_KEY = 'portal-theme';
const toggle = document.querySelector('[data-theme-toggle]');
function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    toggle?.setAttribute('aria-pressed', String(theme === 'dark'));
    document.dispatchEvent(new CustomEvent('portal-theme', { detail: theme }));
}
let stored = null;
try {
    stored = localStorage.getItem(THEME_KEY);
}
catch { /* storage blocked */ }
const queryTheme = new URLSearchParams(location.search).get('theme');
applyTheme(queryTheme === 'light' || queryTheme === 'dark' ? queryTheme : stored === 'dark' ? 'dark' : 'light');
toggle?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
        localStorage.setItem(THEME_KEY, next);
    }
    catch { /* storage blocked */ }
    applyTheme(next);
});
// A browser can leave a partially visible link in place when Tab focuses it.
const topNav = document.querySelector('.top-nav');
topNav.addEventListener('focusin', (e) => {
    e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
// "On this page": the page's section headings, with the one in view marked.
const toc = document.querySelector('[data-toc]');
const headings = [...document.querySelectorAll('main h2[id]')];
if (toc && headings.length >= 3) {
    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', 'On this page');
    const title = document.createElement('p');
    title.className = 'toc-title';
    title.textContent = 'On this page';
    const list = document.createElement('ul');
    const links = headings.map((h) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = `#${h.id}`;
        a.textContent = h.textContent?.trim() ?? h.id;
        li.append(a);
        list.append(li);
        return a;
    });
    nav.append(title, list);
    toc.append(nav);
    toc.hidden = false;
    const mark = () => {
        // The last heading above a line a third of the way down the viewport.
        const line = window.innerHeight / 3;
        let current = 0;
        headings.forEach((h, i) => { if (h.getBoundingClientRect().top <= line) current = i; });
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2)
            current = headings.length - 1;
        links.forEach((a, i) => a.setAttribute('aria-current', String(i === current)));
    };
    let queued = false;
    document.addEventListener('scroll', () => {
        if (queued)
            return;
        queued = true;
        requestAnimationFrame(() => { queued = false; mark(); });
    }, { passive: true });
    mark();
}
const opener = document.querySelector('[data-search-open]');
const dialog = document.querySelector('#site-search-dialog');
const closeButton = dialog.querySelector('.search-close');
const input = dialog.querySelector('#site-search');
const list = dialog.querySelector('#site-search-results');
let returnFocus;
let indexRequest;
let queryVersion = 0;
let matches = [];
let active = -1;

function load() {
    indexRequest ??= fetch(`${BASE}/search.json`).then((res) => {
        if (!res.ok)
            throw new Error('Could not load the search index');
        return res.json();
    }).catch((error) => {
        indexRequest = undefined;
        throw error;
    });
    return indexRequest;
}
function clearResults() {
    matches = [];
    active = -1;
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
}
function openSearch(from) {
    if (dialog.open)
        return;
    returnFocus = from;
    dialog.showModal();
    input.focus();
}
function dismissSearch() {
    queryVersion++;
    input.value = '';
    clearResults();
    dialog.close();
    returnFocus.focus();
}
function navigate(entry) {
    dismissSearch();
    location.href = BASE + entry.href;
}
function selectOption(index) {
    list.children[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const option = list.children[active];
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function render(emptyMessage = 'No matches') {
    if (!matches.length) {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-disabled', 'true');
        li.textContent = emptyMessage;
        list.append(li);
    }
    matches.forEach((entry, i) => {
        const li = document.createElement('li');
        li.id = `search-option-${i}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        const title = document.createElement('span');
        title.textContent = entry.title;
        const kind = document.createElement('span');
        kind.className = 'kind';
        kind.textContent = entry.kind;
        li.append(title, kind);
        li.addEventListener('click', () => navigate(entry));
        list.append(li);
    });
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (matches.length)
        selectOption(0);
}
async function search() {
    const version = ++queryVersion;
    clearResults();
    const q = input.value.trim().toLowerCase();
    if (!q)
        return;
    let all;
    try {
        all = await load();
    }
    catch {
        if (version === queryVersion && dialog.open)
            render('Search is unavailable');
        return;
    }
    if (version !== queryVersion || !dialog.open)
        return;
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
    render();
}
input.addEventListener('input', search);
input.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && matches.length) {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        selectOption((active + step + matches.length) % matches.length);
    }
    else if (e.key === 'Enter' && active >= 0 && !e.isComposing) {
        e.preventDefault();
        navigate(matches[active]);
    }
});
opener.addEventListener('click', () => openSearch(opener));
closeButton.addEventListener('click', dismissSearch);
dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    dismissSearch();
});
dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) {
        // A search field can consume Escape to clear its value.
        e.preventDefault();
        dismissSearch();
    }
    else if (e.key === 'Tab') {
        e.preventDefault();
        // The combobox and Close are the only tab stops. Results use arrow keys.
        (document.activeElement === input ? closeButton : input).focus();
    }
});
document.addEventListener('keydown', (e) => {
    const target = e.target;
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing
        && !dialog.open && !target.isContentEditable && !target.closest('input, textarea, select')) {
        e.preventDefault();
        openSearch(document.activeElement === document.body ? opener : document.activeElement);
    }
});
export {};
