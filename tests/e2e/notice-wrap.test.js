// G4: a notice holding a long path with no spaces (the similarity sort's "💾 Cache: <folder>\.hash_cache.json" line)
// scrolled sideways inside its 300 px box. It wraps now, and may still scroll down past its 100 px height.
// Spec: docs/superpowers/specs/2026-12-10-g4-small-app-fixes-design.md
import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './helpers/electron-app.js';

test.describe('Notice wrap', () => {
    let electronApp, page;

    test.beforeEach(async () => {
        ({ electronApp, page } = await launchApp());
    });

    test.afterEach(async () => {
        if (electronApp) {
            await closeApp(electronApp);
        }
    });

    test('a notice with a long unbroken path wraps instead of scrolling sideways', async () => {
        await page.waitForFunction(() => window.mediaViewer?.notificationContainer);
        await page.evaluate(() => {
            const text = '💾 Cache: C:\\' + 'x'.repeat(240) + '\\.hash_cache.json (3 hashes loaded)';
            window.__notice = window.mediaViewer.showNotification(text, 'info');
        });
        // Measured once its slide-in has finished: mid-animation sizes are the start frame's.
        await page.waitForFunction(() => window.__notice.getAnimations().every((a) => a.playState === 'finished'));
        const box = await page.evaluate(() => {
            const el = window.__notice;
            return { scroll: el.scrollWidth, client: el.clientWidth, width: el.getBoundingClientRect().width };
        });
        expect(box.scroll).toBeLessThanOrEqual(box.client);
        expect(box.width).toBeLessThanOrEqual(300);
    });

    // Found in G4's real-app check: a centred flex item taller than the notice overflowed above its top too, where
    // no scroll reaches, so the wrapped notice's first line ("💾 Cache:") could not be read.
    test('a notice taller than its box shows its first line at the top of its scroll', async () => {
        await page.waitForFunction(() => window.mediaViewer?.notificationContainer);
        await page.evaluate(() => {
            const text = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
            window.__notice = window.mediaViewer.showNotification(text, 'info');
        });
        await page.waitForFunction(() => window.__notice.getAnimations().every((a) => a.playState === 'finished'));
        const at = await page.evaluate(() => {
            const el = window.__notice;
            el.scrollTop = 0;
            const text = el.querySelector('span').getBoundingClientRect();
            return {
                textTop: text.top,
                boxTop: el.getBoundingClientRect().top,
                tall: el.scrollHeight > el.clientHeight,
            };
        });
        expect(at.tall).toBe(true); // the case: it scrolls
        expect(at.textTop).toBeGreaterThanOrEqual(at.boxTop);
    });
});
