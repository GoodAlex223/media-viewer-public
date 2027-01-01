// The progress card (v2 P1b, plan Task 2), moved out of media-viewer.js unchanged. One element serves two forms: the
// sort-progress card (phase, bar, counts, Cancel) and the plain-text progress notification. updateText rebuilds the
// element into text form, which drops the bar and Cancel, so anything reporting during a sort uses updateSort
// (CLAUDE.md § Active gotchas). MediaViewer keeps one-line delegates: updateSortProgress, updateProgressNotification,
// clearProgressNotification, and the progressNotification getter.

// Pure view-model for the sort progress card. Locale-independent thousands grouping so the value is deterministic
// across environments (tests + CI).
export function computeSortProgressView({ phase, current, total }) {
    const hasCount = typeof current === 'number' && typeof total === 'number' && total > 0;
    const groupThousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return {
        phase: phase || '',
        determinate: hasCount,
        percent: hasCount ? Math.min(100, Math.round((current / total) * 100)) : null,
        countsText: hasCount ? `${groupThousands(current)} / ${groupThousands(total)}` : '',
    };
}

export class ProgressCard {
    #el = null;

    /**
     * @param {object} deps
     * @param {HTMLElement} deps.container #notificationContainer
     * @param {import('./sorting.js').SortState} deps.sorting Cancel aborts its run; Cancel shows only while one runs
     */
    constructor({ container, sorting }) {
        this.container = container;
        this.sorting = sorting;
    }

    // The element in either form, or null when none is on screen.
    get element() {
        return this.#el;
    }

    // Update or create a single progress notification instead of creating many.
    updateText(message) {
        if (!this.#el || !this.#el.parentNode) {
            this.#el = document.createElement('div');
            this.#el.className = 'notification info';

            const messageSpan = document.createElement('span');
            messageSpan.className = 'progress-message';
            messageSpan.textContent = message;

            this.#el.appendChild(messageSpan);
            this.#el.style.display = 'flex';
            this.#el.style.alignItems = 'center';

            this.container.appendChild(this.#el);
        } else {
            // Update existing notification.
            // Guard: if the element was taken over by updateSort (which builds a different DOM structure without
            // .progress-message), rebuild the simple text structure so we don't dereference null. The remaining
            // caller is ML worker progress arriving while no prediction sort owns the card — background scoring's
            // requestPredictionScores() firing on its own when extraction finishes with a ready model (see the
            // 'progress' case in media-viewer.js's ML worker handler) — which can still land while a sort's card is
            // up, so the guard stays load-bearing.
            let messageSpan = this.#el.querySelector('.progress-message');
            if (!messageSpan) {
                // Element was in sort-progress card form — reset to simple text form.
                this.#el.className = 'notification info';
                this.#el.innerHTML = '';
                messageSpan = document.createElement('span');
                messageSpan.className = 'progress-message';
                this.#el.appendChild(messageSpan);
                this.#el.style.display = 'flex';
                this.#el.style.alignItems = 'center';
            }
            messageSpan.textContent = message;
        }
    }

    clear() {
        if (this.#el && this.#el.parentNode) {
            this.#el.remove();
            this.#el = null;
        }
    }

    // A sort card with no sort running can only be the similarity "Show" placement's leftover (G2 PR #85 review #14):
    // owned by form, not by a snapshot taken before the placement's awaits, since the element's co-owner is the ML
    // scoring text, whose unconditional clear can land during the placement, after which the placement re-creates a
    // sort card. updateText rebuilds the element into text form, which never carries `notification-progress`. A card
    // while a sort runs is that sort's.
    clearIfOrphaned() {
        if (!this.sorting.isRunning() && this.#el?.classList.contains('notification-progress')) {
            this.clear();
        }
    }

    // Determinate, cancelable sort-progress card (design spec 2026-06-19 §1, Option C). Reuses the same element as
    // updateText (glass, primary left-border, bottom-right container) but renders a phase label, a determinate bar, a
    // counts/% line, and a Cancel button wired to the active sort run.
    updateSort({ phase, current, total }) {
        const view = computeSortProgressView({ phase, current, total });

        if (!this.#el || !this.#el.parentNode) {
            this.#el = document.createElement('div');
            this.container.appendChild(this.#el);
        }
        const el = this.#el;
        el.className = 'notification info notification-progress sticky'; // the notifier's prunes leave it alone

        if (!el.querySelector('.progress-phase')) {
            // One static literal (no whitespace between the nodes, as before); the lint guard (G1)
            // accepts only a static string here, and the phase text goes in below as textContent.
            el.innerHTML = `<div class="progress-phase"></div><div class="progress-track"><div class="progress-fill"></div></div><div class="progress-meta"><span class="progress-counts"></span><button type="button" class="notification-action progress-cancel">Cancel</button></div>`;
            el.querySelector('.progress-cancel').addEventListener('click', () => {
                this.sorting.abort();
            });
        }

        el.querySelector('.progress-phase').textContent = view.phase;
        // Cancel only while a sort can be cancelled (G2 PR 1, M7). A card drawn by Show's new-file placement runs with
        // no sort running, and no abort reaches it: a Cancel there would do nothing.
        el.querySelector('.progress-cancel').hidden = !this.sorting.isRunning();
        const fill = el.querySelector('.progress-fill');
        const counts = el.querySelector('.progress-counts');
        if (view.determinate) {
            el.classList.remove('indeterminate');
            fill.style.width = `${view.percent}%`;
            counts.textContent = `${view.countsText} · ${view.percent}%`;
        } else {
            el.classList.add('indeterminate');
            fill.style.width = '';
            counts.textContent = '';
        }
    }
}
