// Static module, served as-is from portal/public/scripts (no build step).
// Filters a card list as the member types. Matches every word.
const input = document.querySelector('[data-filter]');
const items = [...document.querySelectorAll('[data-filter-list] > [data-filter-text]')];
const count = document.querySelector('[data-filter-count]');
input?.addEventListener('input', () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const item of items) {
        const hit = words.every((w) => (item.dataset.filterText ?? '').includes(w));
        item.hidden = !hit;
        if (hit)
            shown += 1;
    }
    if (count)
        count.textContent = `${shown} of ${items.length}`;
});
export {};
