// Pure helpers the similarity module keeps for itself (v2 P1b D11): copied, not reached through the host, since they
// are a few lines of pure code and a module imports only its own files.

/** "just now", "5 minutes ago", "2 weeks ago": how long ago a cached order was saved. */
export function formatTimeAgo(timestamp) {
    const seconds = Math.floor((Date.now() - timestamp) / 1000);
    if (seconds < 60) return 'just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
    const weeks = Math.floor(days / 7);
    return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
}

/**
 * Whether the user acted between two marks from host.order.mark(): a mark is a flat frozen record of what a user action
 * moves (cursor, file on screen, history, mode), and any field that differs is an action, as core/order.js's
 * userActedSince compares them.
 */
export function marksDiffer(before, after) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].some((k) => before[k] !== after[k]);
}

/**
 * A signal-like view over an `isStopped()` function, read when a queued JXL decode's turn comes up (host.media.decodeJxl
 * reads `.aborted` then). The hash pool stops a file through such a function (it was core/media.js's until P1b PR 2).
 */
export function stoppedSignal(isStopped) {
    return {
        get aborted() {
            return Boolean(isStopped?.());
        },
    };
}
