// Installed once in the rendered Maps page. Each sample belongs to this single listing request.
window.nirvanaGalleryStep = (() => {
    const photos = new Map();
    const target = 10;
    let opened = false;
    let clicks = 0;
    let scrolls = 0;
    const excluded = '[data-review-id], [aria-label*="review" i], a[href*="/contrib/"]';

    function sample(root) {
        if (!root) return;
        for (const el of [root, ...root.querySelectorAll('img, [style*="googleusercontent"]')]) {
            if (el.closest(excluded)) continue;
            const raw = el.currentSrc || el.getAttribute('src') || el.style.backgroundImage || '';
            const match = raw.match(/https:\/\/lh\d+\.googleusercontent\.com\/((?:p|gps-cs-s|grass-cs)\/[A-Za-z0-9_-]{20,})/);
            if (match && !photos.has(match[1])) photos.set(match[1], match[0]);
        }
    }

    return function step() {
        const album = document.querySelector('[role="main"][aria-label^="Photos of " i]');
        const viewer = document.querySelector('[role="application"][aria-label="Photo" i], [jsaction*="magnifier.image"]');
        if (!album && !viewer) {
            if (opened) return;
            const hero = document.querySelector('button[jsaction*="heroHeaderImage"], button[aria-label^="Photo of" i]');
            sample(hero);
            const title = [...document.querySelectorAll('h2,h3')].find(h => /^photos(?:\s*(?:&|and)\s*videos)?$/i.test(h.textContent.trim()));
            const section = title?.parentElement?.nextElementSibling;
            const tiles = [...(section?.querySelectorAll('button[data-index]') || [])]
                .filter(b => !b.closest(excluded) && !/review|street view|video/i.test(b.getAttribute('aria-label') || b.textContent));
            tiles.forEach(sample);
            const entry = tiles.find(b => /^all(?: photos)?$/i.test((b.getAttribute('aria-label') || b.textContent).trim())) || hero;
            if (entry) { opened = true; entry.click(); }
            return;
        }

        sample(album);
        document.querySelectorAll('[jsaction*="magnifier.image"] img').forEach(sample);
        let marker = document.getElementById('nirvana-listing-photos');
        if (!marker) {
            marker = document.createElement('pre');
            marker.id = 'nirvana-listing-photos';
            marker.hidden = true;
            document.body.append(marker);
        }
        marker.textContent = [...photos.values()].join('\n');
        if (photos.size >= target) return;

        // Advance through the album as lazy-loaded thumbnails appear. Never scroll the reviews pane.
        if (album && scrolls < 10) {
            const pane = [album, ...album.querySelectorAll('div')].find(el =>
                el.clientHeight > 0 && el.scrollHeight > el.scrollTop + el.clientHeight + 4
                && /auto|scroll/.test(getComputedStyle(el).overflowY));
            if (pane) { pane.scrollTop += Math.max(400, pane.clientHeight * 0.9); scrolls++; return; }
        }
        const next = document.querySelector('button[aria-label="Next photo" i], button[aria-label="Next image" i]');
        if (next && !next.disabled && clicks < 10) { next.click(); clicks++; }
    };
})();
window.nirvanaGalleryStep();
