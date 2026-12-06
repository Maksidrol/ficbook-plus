(() => {
    'use strict';
    if (globalThis.FicbookCore) return;

    // Applies before routing, including challenge/error documents where the reader
    // deliberately removes its own UI styles. Does not alter verification DOM.
    function installDarkTheme() {
        const theme = document.createElement('style');
        theme.id = 'ficbook-forced-dark-theme';
        const css = `
            html[data-ficbook-theme="dark"] { --ficbook-page-bg:#141414; --ficbook-page-text:#E0E0E0; }
            html[data-ficbook-theme="dark"]:has(#clean-reader-container, #m3-book-card-root) { --ficbook-page-bg:var(--reader-bg, #141414); --ficbook-page-text:var(--reader-text, #E0E0E0); }
            html[data-ficbook-theme="dark"], html[data-ficbook-theme="dark"] body { color-scheme:only dark !important; }
            html[data-ficbook-theme="dark"] .error-box { background-color:#232323 !important; color:#E0E0E0 !important; border-color:#49454F !important; }
            html[data-ficbook-theme="dark"] iframe[src*="challenges.cloudflare.com"] { color-scheme:only dark !important; }
        `;
        let watchedRoot, watchedHead, watchedBody;
        function scheme(node) {
            const tokens = node.style.getPropertyValue('color-scheme').split(/\s+/);
            if (!tokens.includes('dark') || tokens.includes('light') || !tokens.includes('only') || node.style.getPropertyPriority('color-scheme') !== 'important') {
                node.style.setProperty('color-scheme', 'only dark', 'important');
            }
        }
        function color(node, property, value) {
            if (node.style.getPropertyValue(property).replace(/\s+/g, '') !== value.replace(/\s+/g, '') || node.style.getPropertyPriority(property) !== 'important') {
                node.style.setProperty(property, value, 'important');
            }
        }
        function enforce() {
            const root = globalThis.document?.documentElement;
            if (!root) return;
            const head = document.head || root, body = document.body;
            if (root.getAttribute('data-ficbook-theme') !== 'dark') root.setAttribute('data-ficbook-theme', 'dark');
            for (const node of [root, body].filter(Boolean)) {
                if (!node.classList.contains('dark-theme')) node.classList.add('dark-theme');
                if (node.classList.contains('light-theme')) node.classList.remove('light-theme');
                scheme(node);
                // Reader palette variables remain the source of its user-selected colors.
                color(node, 'background-color', 'var(--ficbook-page-bg, #141414)');
                color(node, 'color', 'var(--ficbook-page-text, #E0E0E0)');
            }
            try { if (localStorage.getItem('darkTheme') !== '1') localStorage.setItem('darkTheme', '1'); } catch (_) {}
            if (theme.textContent !== css) theme.textContent = css;
            if (theme.parentNode !== head) head.prepend(theme);
            if (root !== watchedRoot || head !== watchedHead || body !== watchedBody) {
                baseObserver.disconnect();
                baseObserver.observe(document, { childList:true });
                baseObserver.observe(root, { childList:true, attributes:true, attributeFilter:['class','style','data-ficbook-theme'] });
                if (head !== root) baseObserver.observe(head, { childList:true });
                if (body) baseObserver.observe(body, { attributes:true, attributeFilter:['class','style'] });
                baseObserver.observe(theme, { childList:true, characterData:true, subtree:true });
                watchedRoot = root; watchedHead = head; watchedBody = body;
            }
        }
        const baseObserver = new MutationObserver(enforce);
        baseObserver.observe(document, { childList:true });
        function configure(node) {
            if (!node.isConnected || node.ownerDocument !== globalThis.document) return;
            if (node.matches('.cf-turnstile')) {
                scheme(node);
                // Documented implicit-render configuration. Leave an active widget intact.
                if (!node.childElementCount && node.getAttribute('data-theme') !== 'dark') node.setAttribute('data-theme','dark');
            } else if (node.matches('iframe[src]')) {
                try { if (new URL(node.getAttribute('src'), document.baseURI).hostname === 'challenges.cloudflare.com') scheme(node); } catch (_) {}
            }
        }
        function scan(node) {
            if (node.nodeType !== 1) return;
            configure(node);
            if (node.childElementCount) node.querySelectorAll('.cf-turnstile, iframe[src]').forEach(configure);
        }
        const widgetObserver = new MutationObserver(records => {
            for (const record of records) {
                if (record.type === 'attributes') configure(record.target);
                else record.addedNodes.forEach(scan);
            }
        });
        widgetObserver.observe(document, { childList:true, subtree:true, attributes:true, attributeFilter:['class','data-theme','data-sitekey','src','style'] });
        enforce(); if (document.documentElement) scan(document.documentElement);
        window.addEventListener('pageshow', () => { enforce(); if (document.documentElement) scan(document.documentElement); });
        window.addEventListener('storage', event => { if (event.key === 'darkTheme' || event.key === null) enforce(); });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') enforce(); });
    }
    installDarkTheme();

    const READ_PATH = /^\/readfic\/([^/?#]+)(?:\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}|\d+))?\/?$/i;
    const INTENT_KEY = 'fic_navigation_v2';
    const documentUrls = new WeakMap();
    const backHandlers = [];
    const modalOrigins = new WeakMap();
    let nativePort = null;

    function url(value, base = window.location.href) {
        try { return new URL(value, base); } catch (_) { return null; }
    }
    function readRoute(value = window.location.href) {
        const parsed = url(value);
        const match = parsed?.pathname.match(READ_PATH);
        return match ? { ficId: match[1], partId: match[2] || null, url: parsed.href } : null;
    }
    function httpUrl(value, base) {
        const parsed = url(value, base);
        return parsed && ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href : null;
    }
    function ficbookUrl(value) {
        const parsed = url(value);
        return parsed && httpUrl(parsed.href) && (parsed.hostname === 'ficbook.net' || parsed.hostname.endsWith('.ficbook.net')) ? parsed.href : null;
    }
    function clampPct(value) {
        const n = Number(value);
        return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
    }
    function storage(name) {
        try { return globalThis[name] || null; } catch (_) { return null; }
    }
    function jsonRead(storage, key) {
        try { return JSON.parse(storage.getItem(key)); } catch (_) { return null; }
    }
    function jsonWrite(storage, key, value) {
        try { storage.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; }
    }
    function remove(storage, key) {
        try { storage.removeItem(key); } catch (_) {}
    }
    function setNavigationIntent(target, { fresh = false, pct = null } = {}) {
        const route = readRoute(target);
        if (!route) return false;
        // Remove legacy one-shot flags: the target-bound record replaces them.
        ['fic_read_intent', 'fic_nav_fresh_chapter', 'fic_nav_pending_pos'].forEach(k => remove(storage('sessionStorage'), k));
        return jsonWrite(storage('sessionStorage'), INTENT_KEY, {
            version: 2, ficId: route.ficId, partId: route.partId || 'root',
            read: true, fresh: Boolean(fresh), pct: pct === null ? null : clampPct(pct), createdAt: Date.now()
        });
    }
    function peekNavigationIntent() {
        const route = readRoute();
        const record = jsonRead(storage('sessionStorage'), INTENT_KEY);
        if (record?.version === 2 && route && record.ficId === route.ficId && record.partId === (route.partId || 'root')
            && Number.isFinite(record.createdAt) && Date.now() - record.createdAt >= 0 && Date.now() - record.createdAt < 5 * 60 * 1000) {
            return { read: record.read === true, fresh: record.fresh === true, pct: record.pct === null ? null : clampPct(record.pct) };
        }
        if (record) remove(storage('sessionStorage'), INTENT_KEY);
        // Migration only. New UI never produces unbound flags.
        try {
            const read = sessionStorage.getItem('fic_read_intent') === '1';
            const fresh = sessionStorage.getItem('fic_nav_fresh_chapter') === '1';
            const pending = sessionStorage.getItem('fic_nav_pending_pos');
            if (read || fresh || pending !== null) return { read: read || pending !== null, fresh, pct: pending === null ? null : clampPct(pending) };
        } catch (_) {}
        return { read: false, fresh: false, pct: null };
    }
    function consumeNavigationIntent() {
        const intent = peekNavigationIntent();
        [INTENT_KEY, 'fic_read_intent', 'fic_nav_fresh_chapter', 'fic_nav_pending_pos'].forEach(k => remove(storage('sessionStorage'), k));
        return intent;
    }
    function parseHtml(html, sourceUrl) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        documentUrls.set(doc, sourceUrl || window.location.href);
        return doc;
    }
    function documentUrl(doc) {
        return documentUrls.get(doc) || (doc === document ? document.baseURI : window.location.href);
    }
    async function fetchHtml(value, { signal, timeoutMs = 30000, maxBytes = 8 * 1024 * 1024 } = {}) {
        const target = httpUrl(value);
        if (!target) throw new Error('Недопустимый адрес страницы');
        const controller = new AbortController();
        const abort = () => controller.abort(signal?.reason);
        if (signal?.aborted) abort();
        else signal?.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(() => controller.abort(new DOMException('Превышено время загрузки', 'TimeoutError')), timeoutMs);
        let reader;
        try {
            const response = await fetch(target, { signal: controller.signal, credentials: 'same-origin' });
            if (!response.ok) throw new Error('Ошибка загрузки: HTTP ' + response.status);
            const finalUrl = response.url || target;
            if (new URL(finalUrl).origin !== new URL(target).origin) throw new Error('Страница перенаправила на другой сайт');
            const type = response.headers?.get('content-type');
            if (type && !/^(text\/html|application\/xhtml\+xml)\b/i.test(type)) throw new Error('Сервер вернул не HTML');
            let html = '';
            if (response.body?.getReader) {
                reader = response.body.getReader();
                const decoder = new TextDecoder();
                let size = 0;
                while (true) {
                    const chunk = await reader.read();
                    if (chunk.done) break;
                    size += chunk.value.byteLength;
                    if (size > maxBytes) throw new Error('Страница слишком большая');
                    html += decoder.decode(chunk.value, { stream: true });
                }
                html += decoder.decode();
            } else {
                html = await response.text();
                if (new TextEncoder().encode(html).length > maxBytes) throw new Error('Страница слишком большая');
            }
            if (controller.signal.aborted) throw controller.signal.reason || new DOMException('Загрузка отменена', 'AbortError');
            return { html, url: finalUrl, doc: parseHtml(html, finalUrl) };
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
            if (reader) { try { await reader.cancel(); } catch (_) {} }
        }
    }
    function sanitizeHtml(value) {
        if (!value) return '';
        // If the bundled sanitizer fails to load, display plain text rather than untrusted HTML.
        if (!globalThis.DOMPurify?.sanitize) {
            const escaped = document.createElement('div');
            escaped.textContent = String(value);
            return escaped.innerHTML;
        }
        return DOMPurify.sanitize(String(value), {
            USE_PROFILES: { html: true },
            FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'video', 'audio'],
            FORBID_ATTR: ['style', 'srcdoc', 'action', 'formaction'],
            ALLOW_DATA_ATTR: false
        });
    }
    function parseCount(value) {
        const match = String(value || '').match(/(\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?)\s*([kкmм])?/i);
        if (!match) return null;
        const n = Number(match[1].replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
        const suffix = (match[2] || '').toLowerCase();
        return Number.isFinite(n) ? Math.round(n * (suffix === 'k' || suffix === 'к' ? 1000 : suffix === 'm' || suffix === 'м' ? 1000000 : 1)) : null;
    }
    // Separate from position/anchor storage: metadata must never reset reading progress.
    const RECENT_KEY = 'fic_recent_reading_v1';
    const WORKS_KEY = 'fic_work_metadata_v1';
    function shortText(value) { return typeof value === 'string' ? value.trim().slice(0, 300) : ''; }
    function readingTarget(ficId, partId = 'root') {
        if (typeof ficId !== 'string' || !ficId || ficId.length > 150 || /[/?#]/.test(ficId) || typeof partId !== 'string') return null;
        const target = '/readfic/' + ficId + (partId === 'root' ? '' : '/' + partId);
        const route = readRoute(target);
        return route?.ficId === ficId && (route.partId || 'root') === partId ? route.url : null;
    }
    function rememberWork({ ficId, title, coverUrl }) {
        if (!readingTarget(ficId) || !shortText(title)) return false;
        const store = storage('localStorage');
        const old = jsonRead(store, WORKS_KEY);
        const items = Array.isArray(old) ? old.filter(x => x && x.ficId !== ficId && readingTarget(x.ficId)).slice(0, 39) : [];
        const previous = Array.isArray(old) ? old.find(x => x?.ficId === ficId) : null;
        const record = { ficId, title: shortText(title), coverUrl: coverUrl ? httpUrl(coverUrl) : previous?.coverUrl || null };
        if (previous?.title === record.title && previous?.coverUrl === record.coverUrl) return true;
        return jsonWrite(store, WORKS_KEY, [record, ...items]);
    }
    function recordReading({ ficId, partId = 'root', partTitle }) {
        if (!readingTarget(ficId, partId)) return false;
        const store = storage('localStorage');
        const old = jsonRead(store, RECENT_KEY);
        const items = Array.isArray(old) ? old.filter(x => x && readingTarget(x.ficId, x.partId)).slice(0, 20) : [];
        const now = Date.now();
        if (items[0]?.ficId === ficId && items[0]?.partId === partId && now - items[0].updatedAt < 3000) return true;
        return jsonWrite(store, RECENT_KEY, [{ ficId, partId, partTitle: shortText(partTitle), updatedAt: now }, ...items.filter(x => x.ficId !== ficId)].slice(0, 20));
    }
    function readReadingHistory() {
        const store = storage('localStorage');
        const recent = jsonRead(store, RECENT_KEY);
        const metadata = jsonRead(store, WORKS_KEY);
        const candidates = Array.isArray(recent) ? recent.filter(x => x && readingTarget(x.ficId, x.partId) && Number.isFinite(x.updatedAt) && x.updatedAt <= Date.now()).sort((a, b) => b.updatedAt - a.updatedAt) : [];
        // Older installs have positions but no timestamps. Keep them after known recent works.
        try {
            for (let i = 0; i < store.length; i++) {
                const key = store.key(i);
                const prefix = key?.startsWith('fic_last_active_') ? 'fic_last_active_' : key?.startsWith('fic_furthest_read_') ? 'fic_furthest_read_' : null;
                if (!prefix) continue;
                const ficId = key.slice(prefix.length);
                const partId = store.getItem('fic_last_active_' + ficId) || jsonRead(store, 'fic_furthest_read_' + ficId)?.partId;
                if (!candidates.some(x => x.ficId === ficId) && readingTarget(ficId, partId)) candidates.push({ ficId, partId, updatedAt: 0 });
            }
        } catch (_) {}
        const seen = new Set(), result = [];
        for (const item of candidates) {
            if (seen.has(item.ficId)) continue;
            seen.add(item.ficId);
            let saved;
            try { saved = store.getItem('fic_pos_' + item.ficId + '_' + item.partId); } catch (_) { continue; }
            const pct = Number(saved);
            if (saved === null || saved.trim() === '' || !Number.isFinite(pct) || pct < 0 || pct > 1) continue;
            const meta = Array.isArray(metadata) ? metadata.find(x => x?.ficId === item.ficId) : null;
            result.push({ ...item, partTitle: shortText(item.partTitle), url: readingTarget(item.ficId, item.partId), pct, title: shortText(meta?.title) || 'Сохранённая работа', coverUrl: meta?.coverUrl ? httpUrl(meta.coverUrl) : null });
            if (result.length === 20) break;
        }
        return result;
    }
    function createBookIcon() {
        const ns = 'http://www.w3.org/2000/svg';
        const icon = document.createElementNS(ns, 'svg');
        icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('fill', 'currentColor');
        icon.setAttribute('aria-hidden', 'true'); icon.setAttribute('focusable', 'false');
        const path = document.createElementNS(ns, 'path');
        // Material menuBook, also used by the reader's chapter menu.
        path.setAttribute('d', 'M21 5c-1.11-.35-2.33-.5-3.5-.5-1.95 0-4.05.4-5.5 1.5-1.45-1.1-3.55-1.5-5.5-1.5S2.45 4.65 1 5.75V19c0 .55.45 1 1 1 .1 0 .2 0 .3-.05C3.7 19.35 5.5 19 7 19c1.95 0 4.05.4 5.5 1.5 1.35-.85 3.1-1.5 5.5-1.5 1.65 0 3.35.3 4.75 1.05.41.21.9-.09.9-.55V5.75C22.85 5.3 22 5 21 5zM11 18.5c-1.1-.65-2.5-1-4-1-1.25 0-2.45.2-3.5.65V7c1-.45 2.25-.7 3.5-.7 1.5 0 2.9.35 4 1v11.2zm10-.85c-1.05-.45-2.25-.65-3.5-.65-1.5 0-2.9.35-4 1V7.3c1.1-.65 2.5-1 4-1 1.25 0 2.45.25 3.5.7v10.65z');
        icon.appendChild(path); return icon;
    }
    function handleBack() {
        for (let i = backHandlers.length - 1; i >= 0; i--) {
            try { if (backHandlers[i]()) return true; } catch (error) { console.error('[Ficbook] Back handler failed', error); }
        }
        return false;
    }
    function registerBackHandler(handler) {
        backHandlers.push(handler);
        return () => { const index = backHandlers.indexOf(handler); if (index >= 0) backHandlers.splice(index, 1); };
    }
    function focusModal(node) {
        if (!node) return;
        if (!modalOrigins.has(node)) modalOrigins.set(node, document.activeElement);
        node.setAttribute('role', 'dialog'); node.setAttribute('aria-modal', 'true'); node.tabIndex = -1;
        if (!node.dataset.ficbookFocusTrap) {
            node.dataset.ficbookFocusTrap = '1';
            node.addEventListener('keydown', event => {
                if (event.key !== 'Tab') return;
                const items = [...node.querySelectorAll('button, a[href], input, select, textarea, [tabindex="0"]')]
                    .filter(item => !item.disabled && item.getClientRects().length > 0);
                const index = items.indexOf(document.activeElement);
                if (!items.length) { event.preventDefault(); node.focus(); }
                else if (event.shiftKey && index <= 0) { event.preventDefault(); items[items.length - 1].focus(); }
                else if (!event.shiftKey && (index < 0 || index === items.length - 1)) { event.preventDefault(); items[0].focus(); }
            });
        }
        (node.querySelector('button, [tabindex="0"]') || node).focus({ preventScroll: true });
    }
    function restoreModalFocus(node) {
        const previous = modalOrigins.get(node);
        modalOrigins.delete(node);
        if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true });
    }
    function connectNative() {
        if (!globalThis.browser?.runtime?.connectNative || nativePort) return;
        try {
            const port = browser.runtime.connectNative('ficbook');
            nativePort = port;
            port.onMessage.addListener(message => {
                if (nativePort !== port) return;
                if (message?.type !== 'back' || !Number.isSafeInteger(message.id) || message.id < 1) return;
                const handled = document.visibilityState === 'visible' && handleBack();
                try { port.postMessage({ type: 'back-result', id: message.id, handled }); } catch (_) {}
            });
            port.onDisconnect.addListener(() => { if (nativePort === port) nativePort = null; });
        } catch (_) { nativePort = null; }
    }
    globalThis.FicbookCore = Object.freeze({
        readRoute, httpUrl, ficbookUrl, clampPct, storage, jsonRead, jsonWrite, remove,
        setNavigationIntent, peekNavigationIntent, consumeNavigationIntent,
        parseHtml, documentUrl, fetchHtml, sanitizeHtml, parseCount, rememberWork, recordReading, readReadingHistory, createBookIcon,
        registerBackHandler, handleBack, focusModal, restoreModalFocus
    });
    connectNative();
    window.addEventListener('pageshow', connectNative);
})();
