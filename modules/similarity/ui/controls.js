// The similarity module's header controls (v2 P1b D6): today's Sort button, algorithm picker and K setting, with today's
// IDs, classes, titles and attributes (they were index.html's), built into the module's own part of the header's sort
// slot (host.ui.sortSlot()). Core shows and hides the slot (the drop zone, Tournament mode), so a hidden slot hides
// these too; the K setting shows only for the Simple algorithm. Built with document.createElement: module code never
// looks the document up (M-2).

/**
 * @param {import('../../../core/host-api.js').Host} host
 * @param {{ sorters: ReadonlyArray<{ id: string, label: string }>, algorithm: string, kValue: string,
 *     onSort: (forceResort: boolean) => void, onAlgorithm: (value: string) => void, onK: (input: HTMLInputElement) => void }} options
 * @returns {null | { button: HTMLButtonElement, label: HTMLElement, select: HTMLSelectElement, settings: HTMLElement,
 *     kInput: HTMLInputElement, setLabel: (text: string) => void, setAlgorithm: (value: string) => void }}
 *     null when the slot is gone (the module was disposed)
 */
export function renderSortControls(host, { sorters, algorithm, kValue, onSort, onAlgorithm, onK }) {
    const part = host.ui.sortSlot();
    if (!part) {
        return null;
    }

    const button = document.createElement('button');
    button.className = 'sort-similarity-btn';
    button.id = 'sortSimilarityBtn';
    button.title = 'Sort by visual similarity. Shift+click to force re-sort (ignores cache).';
    button.style.display = 'inline-flex';
    const icon = document.createElement('span');
    icon.className = 'btn-icon';
    const glyph = document.createElement('i');
    glyph.dataset.lucide = 'shuffle';
    icon.appendChild(glyph);
    const label = document.createElement('span');
    label.className = 'btn-label';
    label.textContent = 'Sort by Similarity';
    button.append(icon, label);
    button.addEventListener('click', (e) => onSort(e.shiftKey));

    const select = document.createElement('select');
    select.className = 'sort-algorithm-select';
    select.id = 'sortAlgorithmSelect';
    select.title = 'Choose sorting algorithm';
    select.style.display = 'inline-flex';
    for (const sorter of sorters) {
        const option = document.createElement('option');
        option.value = sorter.id;
        option.textContent = sorter.label;
        select.appendChild(option);
    }
    select.value = algorithm;
    select.addEventListener('change', (e) => onAlgorithm(e.target.value));

    const settings = document.createElement('div');
    settings.className = 'sort-settings';
    settings.id = 'sortSettings';
    const kLabel = document.createElement('label');
    kLabel.htmlFor = 'sortKValue';
    kLabel.title = 'Number of neighbors to check per file';
    kLabel.textContent = 'K:';
    const kInput = document.createElement('input');
    kInput.type = 'number';
    kInput.id = 'sortKValue';
    kInput.min = '10';
    kInput.setAttribute('value', '500');
    kInput.step = '10';
    kInput.title = 'Number of neighbors to check';
    kInput.value = kValue;
    kInput.addEventListener('change', (e) => onK(e.target));
    settings.append(kLabel, kInput);

    part.append(button, select, settings);
    host.ui.icons(button);

    const controls = {
        button,
        label,
        select,
        settings,
        kInput,
        setLabel: (text) => {
            label.textContent = text;
        },
        // The picker shows `value`, and K shows only for Simple.
        setAlgorithm: (value) => {
            select.value = value;
            settings.style.display = value === 'simple' ? 'inline-flex' : 'none';
        },
    };
    controls.setAlgorithm(algorithm);
    return controls;
}
