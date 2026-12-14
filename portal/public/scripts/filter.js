// Static module, served as-is from portal/public/scripts (no build step).
// The sidebar's search filters every list on the page marked
// data-filter-list (the sidebar itself and, on an index, its tiles) as the
// member types. Matches every word. The count names the list marked
// data-filter-counted; a data-filter-group with nothing left hides.
const input = document.querySelector('[data-filter]');
const items = [...document.querySelectorAll('[data-filter-list] [data-filter-text]')];
const counted = [...document.querySelectorAll('[data-filter-counted] [data-filter-text]')];
const count = document.querySelector('[data-filter-count]');
input?.addEventListener('input', () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const item of items)
        item.hidden = !words.every((w) => (item.dataset.filterText ?? '').includes(w));
    for (const group of document.querySelectorAll('[data-filter-group]'))
        group.hidden = ![...group.querySelectorAll('[data-filter-text]')].some((item) => !item.hidden);
    if (count)
        count.textContent = `${counted.filter((item) => !item.hidden).length} of ${counted.length}`;
});
export {};
