(() => {
    'use strict';
    if (globalThis.FicbookProgress) return;

    function create(adapter) {
        let generation = 0;
        let chapter = null;
        let lastAnchor = null;
        let lastScrollAt = 0;
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const timeout = ms => new Promise(resolve => setTimeout(resolve, ms));

        function textNodes(content) {
            const nodes = [];
            const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
                acceptNode: node => node.parentElement?.closest('.m3-card, script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
            });
            for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
            return nodes;
        }
        function signature(content) {
            const text = textNodes(content).map(node => node.data).join('');
            return text.length + ':' + text.slice(0, 80) + ':' + text.slice(-80);
        }
        function measure(content = adapter.getContent()) {
            if (!content) return 0;
            if (document.body.classList.contains('is-paged-mode')) {
                const max = content.scrollWidth - content.clientWidth;
                return max > 0 ? FicbookCore.clampPct(content.scrollLeft / max) : 0;
            }
            const max = document.documentElement.scrollHeight - window.innerHeight;
            return max > 0 ? FicbookCore.clampPct(window.scrollY / max) : 0;
        }
        function capture(content = adapter.getContent()) {
            if (!content || !chapter || content !== chapter.content) return null;
            const paged = document.body.classList.contains('is-paged-mode');
            const rect = content.getBoundingClientRect();
            const x = Math.max(2, Math.min(window.innerWidth - 2, rect.left + 12));
            const y = Math.max(12, Math.min(window.innerHeight - 12, paged ? rect.top + 12 : 12));
            const layers = [...document.querySelectorAll('.m3-paged-touch-zones, .m3-bottom-sheet-scrim.open, .m3-bottom-sheet.open, .m3-dialog-scrim.is-open, .m3-footnote-scrim.open, .m3-footnote-dialog.open')];
            const visibility = layers.map(layer => layer.style.visibility);
            const wrapper = content.closest('#clean-reader-container');
            const inert = wrapper?.inert;
            if (wrapper) wrapper.inert = false;
            layers.forEach(layer => { layer.style.visibility = 'hidden'; });
            let node, offset = 0;
            try {
                const caret = document.caretPositionFromPoint?.(x, y);
                const range = caret ? null : document.caretRangeFromPoint?.(x, y);
                node = caret?.offsetNode || range?.startContainer;
                offset = caret?.offset ?? range?.startOffset ?? 0;
            } finally {
                layers.forEach((layer, index) => { layer.style.visibility = visibility[index]; });
                if (wrapper) wrapper.inert = inert;
            }
            const nodes = textNodes(content);
            if (!node || node.nodeType !== Node.TEXT_NODE || !nodes.includes(node)) {
                node = nodes.find(candidate => {
                    if (!candidate.data.trim()) return false;
                    const range = document.createRange();
                    range.setStart(candidate, 0); range.setEnd(candidate, Math.min(1, candidate.length));
                    const bounds = range.getBoundingClientRect();
                    return bounds.bottom >= y && bounds.top < window.innerHeight && bounds.left >= rect.left - 2 && bounds.left < window.innerWidth;
                });
                offset = 0;
            }
            if (!node) return null;
            offset = Math.min(node.length, Math.max(0, offset));
            const range = document.createRange(); range.setStart(node, offset); range.collapse(true);
            return {
                version: 1, signature: chapter.signature, textIndex: nodes.indexOf(node), offset,
                quote: node.data.slice(Math.max(0, offset - 16), offset + 16),
                viewportY: range.getBoundingClientRect().top, pct: measure(content)
            };
        }
        function restoreAnchor(anchor, content) {
            if (!anchor || anchor.version !== 1 || anchor.signature !== chapter?.signature
                || !Number.isSafeInteger(anchor.textIndex) || !Number.isSafeInteger(anchor.offset) || anchor.textIndex < 0 || anchor.offset < 0) return false;
            const node = textNodes(content)[anchor.textIndex];
            if (!node || anchor.offset > node.length || node.data.slice(Math.max(0, anchor.offset - 16), anchor.offset + 16) !== anchor.quote) return false;
            const range = document.createRange(); range.setStart(node, anchor.offset); range.collapse(true);
            const rect = range.getBoundingClientRect();
            if (document.body.classList.contains('is-paged-mode')) {
                const bounds = content.getBoundingClientRect();
                const width = content.clientWidth;
                if (width <= 0) return false;
                const page = Math.max(0, Math.floor((content.scrollLeft + rect.left - bounds.left + 2) / width));
                content.scrollLeft = page * width;
            } else {
                const y = Number.isFinite(anchor.viewportY) ? Math.max(0, Math.min(window.innerHeight / 2, anchor.viewportY)) : 12;
                window.scrollTo(0, Math.max(0, window.scrollY + rect.top - y));
            }
            return true;
        }
        function applyPct(pct, content) {
            if (document.body.classList.contains('is-paged-mode')) {
                const width = content.clientWidth;
                const max = Math.max(0, content.scrollWidth - width);
                content.scrollLeft = width > 0 ? Math.round(max * pct / width) * width : 0;
            } else {
                window.scrollTo(0, Math.max(0, document.documentElement.scrollHeight - window.innerHeight) * pct);
            }
        }
        function bind(ficId, partId, content) {
            generation++;
            adapter.setRestoring(false);
            chapter = content ? { ficId, partId: partId || 'root', content, signature: signature(content) } : null;
            lastAnchor = null;
        }
        function record(pct) {
            lastAnchor = capture();
            if (lastAnchor && chapter) {
                lastAnchor.pct = FicbookCore.clampPct(pct);
                FicbookCore.jsonWrite(FicbookCore.storage('localStorage'), adapter.anchorKey(chapter.ficId, chapter.partId), lastAnchor);
            }
        }
        async function settle(content, waitForAssets) {
            if (waitForAssets) {
                await Promise.race([Promise.resolve(adapter.waitForFonts?.()).catch(() => {}), timeout(3200)]);
                const pending = [...content.querySelectorAll('img')].filter(img => !img.complete);
                const cleanup = [];
                try {
                    await Promise.race([Promise.all(pending.map(img => new Promise(resolve => {
                        const done = () => resolve();
                        img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true });
                        cleanup.push(() => { img.removeEventListener('load', done); img.removeEventListener('error', done); });
                    }))), timeout(600)]);
                } finally { cleanup.forEach(fn => fn()); }
            }
            await frame(); await frame();
        }
        async function restore(pct, { anchor = null, useSavedAnchor = false, waitForAssets = true, change = null } = {}) {
            const content = adapter.getContent();
            if (!content || !chapter || chapter.content !== content) { if (change) change(); return; }
            const token = ++generation;
            const target = chapter;
            const value = FicbookCore.clampPct(pct);
            if (useSavedAnchor && !anchor) {
                const stored = FicbookCore.jsonRead(FicbookCore.storage('localStorage'), adapter.anchorKey(target.ficId, target.partId));
                if (stored && Math.abs(FicbookCore.clampPct(stored.pct) - value) < 0.01) anchor = stored;
            }
            adapter.setRestoring(true);
            try {
                if (change) change();
                await settle(content, waitForAssets);
                if (token !== generation || chapter !== target || adapter.getContent() !== content || !content.isConnected) return;
                adapter.onMetrics();
                if (!restoreAnchor(anchor, content)) applyPct(value, content);
                adapter.onMetrics();
                await frame();
                if (token === generation) lastAnchor = capture(content);
            } finally { if (token === generation) adapter.setRestoring(false); }
        }
        function reflow(change, { preserve = true } = {}) {
            if (!preserve) { generation++; adapter.setRestoring(false); change(); adapter.onMetrics(); return Promise.resolve(); }
            const content = adapter.getContent();
            const pct = measure(content);
            const anchor = capture(content);
            return restore(pct, { anchor, change });
        }
        function onScroll() { lastScrollAt = Date.now(); }
        function onResize() {
            if (adapter.isBlocked() || Date.now() - lastScrollAt < 180 || !lastAnchor) { adapter.onMetrics(); return; }
            void restore(lastAnchor.pct, { anchor: lastAnchor, waitForAssets: false });
        }
        function cancel() { generation++; adapter.setRestoring(false); }
        return { bind, record, measure, capture, restore, reflow, onResize, onScroll, cancel };
    }
    globalThis.FicbookProgress = Object.freeze({ create });
})();
