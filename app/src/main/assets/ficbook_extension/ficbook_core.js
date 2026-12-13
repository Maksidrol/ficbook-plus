(() => {
    'use strict';
    if (globalThis.FicbookCore) return;

    // Applies before routing, including challenge/error documents where the reader
    // deliberately removes its own UI styles. Does not alter verification DOM.
    function installDarkTheme() {
        const theme = document.createElement('style');
        theme.id = 'ficbook-forced-dark-theme';
        // System badges and notices keep the same semantic colors on every route.
        const emphasisPalette = [
            ['.ds-label.direction-het', '#1A3320', '#6BCB77', '#2D5538'],
            ['.ds-label.direction-slash', '#0D2B38', '#82C8E5', '#1A4A5E'],
            ['.ds-label.direction-gen', '#2A1F0E', '#E8A44A', '#4A3520'],
            ['.ds-label.direction-femslash', '#2D1220', '#F08EAE', '#4E2038'],
            ['.ds-label.direction-mixed', '#2A2000', '#FFD966', '#4A3800'],
            ['.ds-label.direction-other', '#1A1A2E', '#9E9EC8', '#303050'],
            ['.ds-label.direction-article', '#252525', '#B0B0B0', '#404040'],
            ['.ds-label.ds-label-rating-G', '#0E2A1A', '#66BB6A', '#1A4A2A'],
            ['.ds-label.ds-label-rating-PG-13', '#0E2A1A', '#81C784', '#1A4A2A'],
            ['.ds-label.ds-label-rating-R', '#2A1800', '#FFA040', '#4A2E00'],
            ['.ds-label.ds-label-rating-NC-17', '#2A0E0E', '#EF6C6C', '#4A1A1A'],
            ['.ds-label.ds-label-rating-NC-21', '#2A0A0A', '#FF5252', '#4A1010'],
            ['.ds-label.ds-label-status-finished', '#1A1A2E', '#9E9EC8', '#303050'],
            ['.ds-label.ds-label-status-in-progress', '#2A2200', '#FFCC40', '#4A3C00'],
            ['.ds-label.ds-label-status-frozen', '#0A2030', '#80C8DC', '#1A4050'],
            ['.ds-label.ds-label-hot, .m3-card-badge-hot, [data-ficbook-badge="hot"]', '#2A1500', '#FF8A65', '#4A2A00'],
            ['.ds-label.ds-label-top, .m3-card-badge-award', '#2A2200', '#FFC107', '#4A3C00'],
            ['.ds-label.ds-label-translate', '#0A2030', '#60C8DC', '#1A4050'],
            ['.alert.alert-warning', '#2A2200', '#FFD966', '#4A3C00'],
            ['.alert.alert-success', '#0E2A1A', '#81C784', '#1A4A2A'],
            ['.alert.alert-info', '#0A2030', '#80C8DC', '#1A4050'],
            ['.alert.alert-danger', '#2A0E0E', '#FFB4AB', '#4A1A1A']
        ];
        const emphasisCss = emphasisPalette.map(([selectors, bg, fg, border]) =>
            selectors.split(',').map(selector => 'html[data-ficbook-theme="dark"] ' + selector.trim()).join(',') +
            ' { --ficbook-emphasis-bg:' + bg + '; --ficbook-emphasis-fg:' + fg + '; --ficbook-emphasis-border:' + border + '; }').join('\n');
        const css = emphasisCss + `
            html[data-ficbook-theme="dark"] { --ficbook-page-bg:#141414; --ficbook-page-text:#E0E0E0; }
            html[data-ficbook-theme="dark"]:has(#clean-reader-container, #m3-book-card-root) { --ficbook-page-bg:var(--reader-bg, #141414); --ficbook-page-text:var(--reader-text, #E0E0E0); }
            html[data-ficbook-theme="dark"], html[data-ficbook-theme="dark"] body { color-scheme:only dark !important; }
            html[data-ficbook-theme="dark"] :where(.ds-label, .m3-card-badge-hot, .m3-card-badge-award, [data-ficbook-badge], .alert) { --ficbook-emphasis-bg:var(--md-surface-container, #1B1B1B); --ficbook-emphasis-fg:var(--md-on-surface-variant, #9E9E9E); --ficbook-emphasis-border:#49454F; }
            html[data-ficbook-theme="dark"] :is(.ds-label, .m3-card-badge-hot, .m3-card-badge-award, [data-ficbook-badge], .alert):not(.user-badge, .user-badge *, user-badge, user-badge *) { background:var(--ficbook-emphasis-bg, var(--md-surface-container, #1B1B1B)) !important; color:var(--ficbook-emphasis-fg, var(--md-on-surface-variant, #9E9E9E)) !important; border-color:var(--ficbook-emphasis-border, #49454F) !important; }
            html[data-ficbook-theme="dark"] :is(.ds-label, .m3-card-badge-hot, .m3-card-badge-award, [data-ficbook-badge]):not(.user-badge, .user-badge *, user-badge, user-badge *) { border:1px solid var(--ficbook-emphasis-border, #49454F) !important; }
            html[data-ficbook-theme="dark"] .ds-label.ds-label-regular:not(.user-badge, .user-badge *, user-badge, user-badge *) { border-color:var(--md-surface-tint-active, #3D3558) !important; }
            html[data-ficbook-theme="dark"] :is(sup, span, mark)[data-ficbook-badge="hot"] { display:inline-block; vertical-align:baseline !important; font-size:.85em !important; line-height:1.3 !important; padding:1px 5px; border-radius:8px; max-width:100%; box-sizing:border-box; }
            html[data-ficbook-theme="dark"] .alert { border-radius:12px; }
            html[data-ficbook-theme="dark"] .css-highlight-target:target:not(#content, #content *, .blog-post *, .comment-container *, .user-badge, .user-badge *, user-badge, user-badge *) { background-color:var(--md-surface-tint, #2A2A3E) !important; }
            html[data-ficbook-theme="dark"] .error-box { background-color:#232323 !important; color:#E0E0E0 !important; border-color:#49454F !important; }
            html[data-ficbook-theme="dark"] .free-premium-block { background:var(--md-surface-container, #1B1B1B) !important; color:var(--md-on-surface, #E6E1E5) !important; border:1px solid var(--md-outline-variant, #49454F); }
            html[data-ficbook-theme="dark"] .free-premium-block :is(.text-bold, span, strong, b, p) { color:inherit !important; }
            html[data-ficbook-theme="dark"] :is(.dialog-frame-root, .modal-content) { color:var(--md-on-surface, #E6E1E5) !important; }
            html[data-ficbook-theme="dark"] :is(.dialog-frame-root .dialog-content, .modal-content) { background:var(--md-surface-container-high, #2B2B2B) !important; border-radius:16px !important; }
            html[data-ficbook-theme="dark"] :is(.dialog-frame-root, .modal-content) :where(.ds-btn, .btn, input[type="submit"], input[type="button"]) { min-height:44px; border-radius:12px !important; background:var(--md-surface-container, #1B1B1B) !important; color:var(--md-on-surface, #E6E1E5) !important; border-color:var(--md-outline-variant, #49454F) !important; }
            html[data-ficbook-theme="dark"] :is(.dialog-frame-root, .modal-content) :is(.ds-btn-primary, .btn-primary) { background:var(--md-primary-container, #4F378B) !important; color:var(--md-on-primary-container, #EADDFF) !important; }
            html[data-ficbook-theme="dark"] iframe[src*="challenges.cloudflare.com"] { color-scheme:only dark !important; }
            html:has(#clean-reader-container, #m3-book-card-root) :is(#m3-bottom-nav, .offline-nav) { display:none !important; }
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
    // Some mobile engines retain :active on focused links. Track only the
    // physical press, without changing click, navigation or pointer capture.
    const iconControls = [
        '#m3-bottom-nav a','#m3-sections-toggle',
        '#m3-search-row .v-dropdown-menu-toggle','#m3-search-row .site-search-toggle','#m3-search-row .btn-top-bar',
        '.m3-fab','.m3-connected-btn','.m3-split-stepper-btn','.m3-split-btn-trailing',
        '.m3-card-top-bar-btn','.m3-card-dock-icon-btn','.m3-resume-banner-close','.m3-zoom-btn','.offline-icon-button'
    ].join(',');
    let pressedIcon = null, pressedPointer = null;
    const clearIconPress = () => { pressedIcon?.removeAttribute('data-m3-icon-pressed'); pressedIcon=null;pressedPointer=null; };
    const ownsIconPointer=event=>pressedPointer==null || event.pointerId==null || event.pointerId===pressedPointer;
    document.addEventListener('pointerdown',event=>{
        clearIconPress();
        if (event.isPrimary===false || event.button!==0) return;
        const control=event.target?.closest?.(iconControls);
        if (!control || control.matches(':disabled,.disabled,[aria-disabled="true"]')) return;
        pressedIcon=control;pressedPointer=event.pointerId; control.setAttribute('data-m3-icon-pressed','');
    },{capture:true,passive:true});
    for (const type of ['pointerup','pointercancel']) document.addEventListener(type,event=>{if(ownsIconPointer(event))clearIconPress();},{capture:true,passive:true});
    document.addEventListener('lostpointercapture',event=>{if(pressedIcon?.contains(event.target) && ownsIconPointer(event))clearIconPress();},{capture:true,passive:true});
    document.addEventListener('pointerleave',event=>{
        if(event.target!==pressedIcon || !ownsIconPointer(event))return;
        const box=pressedIcon.getBoundingClientRect();
        if(!Number.isFinite(event.clientX) || event.clientX<box.left || event.clientX>=box.right || event.clientY<box.top || event.clientY>=box.bottom)clearIconPress();
    },{capture:true,passive:true});
    for (const type of ['blur','pagehide','popstate']) window.addEventListener(type,clearIconPress);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')clearIconPress();});

    function installLegacyBadges() {
        // Unclassified highlighted captions belong to the site's help, never reader text.
        if (!['/faq','/rules'].includes(window.location.pathname.replace(/\/$/,''))) return;
        const selector = 'sup, mark, span[style]';
        function update(node) {
            if (!node?.matches(selector) || !node.isConnected) return;
            const text = node.textContent.replace(/\s+/g,' ').trim();
            const highlighted = node.tagName !== 'SPAN' || Boolean(node.style.backgroundColor || node.style.background);
            const hot = highlighted && /^Горячая (?:работа|заявка)!?$/i.test(text) && !node.closest('#content, .blog-post, .comment-container, .user-badge, user-badge, [contenteditable]');
            if (hot) { if (node.dataset.ficbookBadge !== 'hot') node.dataset.ficbookBadge = 'hot'; }
            else if (node.dataset.ficbookBadge === 'hot') node.removeAttribute('data-ficbook-badge');
        }
        function scan(node) {
            if (node?.nodeType !== 1) return;
            update(node); node.querySelectorAll(selector).forEach(update);
        }
        const observer = new MutationObserver(records => {
            for (const record of records) {
                if (record.type === 'attributes') scan(record.target);
                else {
                    for (let node = record.target.nodeType === 1 ? record.target : record.target.parentElement; node; node = node.parentElement) update(node);
                    record.addedNodes.forEach(scan);
                }
            }
        });
        observer.observe(document, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['class','style','data-ficbook-badge']});
        if (document.documentElement) scan(document.documentElement);
        window.addEventListener('pageshow', () => { if (document.documentElement) scan(document.documentElement); });
    }
    installLegacyBadges();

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
        const local = globalThis.FicbookOffline?.route(value);
        if (local) return local;
        const parsed = url(value);
        const match = parsed?.pathname.match(READ_PATH);
        return match ? { ficId: match[1], partId: match[2] || null, url: parsed.href } : null;
    }
    function httpUrl(value, base) {
        const local = globalThis.FicbookOffline?.resolve(value, base);
        if (local) return local;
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
    function footnoteData(doc = document) {
        for (const script of doc.querySelectorAll('script:not([src])')) {
            const source = script.textContent;
            const match = source.match(/\b(?:const|let|var)\s+textFootnotes\s*=\s*\{/);
            if (!match) continue;
            const start = match.index + match[0].length - 1;
            let depth = 0, quoted = false, escaped = false;
            for (let i = start; i < source.length; i++) {
                const code = source.charCodeAt(i);
                if (quoted) {
                    if (escaped) escaped = false;
                    else if (code === 92) escaped = true;
                    else if (code === 34) quoted = false;
                } else if (code === 34) quoted = true;
                else if (code === 123) depth++;
                else if (code === 125 && --depth === 0) {
                    try {
                        const value = JSON.parse(source.slice(start,i+1));
                        return Object.fromEntries(Object.entries(value).filter(([,html]) => typeof html === 'string'));
                    } catch (_) { break; }
                }
            }
        }
        return {};
    }
    async function fetchHtml(value, { signal, timeoutMs = 30000, maxBytes = 8 * 1024 * 1024, allowCache = true, allowRedirects = true } = {}) {
        if (globalThis.FicbookOffline) return globalThis.FicbookOffline.fetchHtml(value, { signal });
        const target = httpUrl(value);
        if (!target) throw new Error('Недопустимый адрес страницы');
        if (allowCache && navigator.onLine === false && nativeOffline && globalThis.FicbookDownloads && readRoute(target)) {
            try { return await globalThis.FicbookDownloads.cachedChapter(target); }
            catch (_) { throw Object.assign(new Error('Эта глава не скачана. Откройте Скачанное'), { offlineUnavailable:true }); }
        }
        const controller = new AbortController();
        const abort = () => controller.abort(signal?.reason);
        if (signal?.aborted) abort();
        else signal?.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(() => controller.abort(new DOMException('Превышено время загрузки', 'TimeoutError')), timeoutMs);
        let reader;
        try {
            if (nativeOffline && ficbookUrl(target) && globalThis.FicbookDownloads) await globalThis.FicbookDownloads.checkServerLimit();
            const response = await fetch(target, { signal: controller.signal, credentials: 'same-origin', redirect:allowRedirects ? 'follow' : 'error' });
            if (!response.ok) throw Object.assign(new Error('Ошибка загрузки: HTTP ' + response.status), { status:response.status,retryAfter:response.headers?.get('Retry-After') || '' });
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
        } catch (error) {
            if (nativeOffline && ficbookUrl(target) && globalThis.FicbookDownloads) await globalThis.FicbookDownloads.recordServerLimit(error);
            if (allowCache && !signal?.aborted && nativeOffline && globalThis.FicbookDownloads && readRoute(target)) {
                try { return await globalThis.FicbookDownloads.cachedChapter(target); } catch (_) { /* Preserve the original network failure. */ }
            }
            throw error;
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
    function imageUrl(img, base = img && documentUrl(img.ownerDocument)) {
        if (!img) return null;
        const candidates = ['data-src', 'data-original', 'data-lazy-src'].map(name => img.getAttribute(name));
        if (img.hasAttribute('srcset') || img.closest('picture')?.querySelector('source[srcset]')) candidates.push(img.currentSrc);
        const sets = [img.getAttribute('data-srcset'), img.getAttribute('srcset')];
        for (const set of sets) {
            if (set && !/\b(?:data|javascript):/i.test(set)) candidates.push(...set.split(',').map(value => value.trim().split(/\s+/)[0]).reverse());
        }
        candidates.push(img.getAttribute('src'));
        candidates.push(img.currentSrc);
        for (const source of img.closest('picture')?.querySelectorAll('source') || []) {
            if (source.media && !img.ownerDocument.defaultView?.matchMedia?.(source.media).matches) continue;
            const set = source.getAttribute('data-srcset') || source.getAttribute('srcset');
            if (set && !/\b(?:data|javascript):/i.test(set)) candidates.push(...set.split(',').map(value => value.trim().split(/\s+/)[0]).reverse());
        }
        for (const candidate of candidates) {
            if (!candidate?.trim()) continue;
            const parsed = httpUrl(candidate.trim(), base);
            if (parsed) return parsed;
        }
        return null;
    }
    // Server HTML carries the cover before the site's component creates its img.
    function workCoverUrl(doc = document, base = documentUrl(doc)) {
        const hat = doc.querySelector('section.fanfic-hat, section.chapter-info');
        const url = imageUrl(hat?.querySelector('.fanfic-hat-cover img, .fanfic-hat-cover-picture img'), base);
        if (url) return url;
        const cover = hat?.querySelector('fanfic-cover, [src-mobile][src-desktop]');
        for (const name of ['src-mobile', 'src-desktop', 'src-original']) {
            const src = cover?.getAttribute(name)?.trim();
            const parsed = src && httpUrl(src, base);
            if (parsed) return parsed;
        }
        return null;
    }
    function rememberWork({ ficId, title, coverUrl }) {
        if (!readingTarget(ficId)) return false;
        const store = storage('localStorage');
        const old = jsonRead(store, WORKS_KEY);
        const recent = jsonRead(store, RECENT_KEY);
        const pinned = new Set(Array.isArray(recent) ? recent.filter(x => x && readingTarget(x.ficId, x.partId)).map(x => x.ficId) : []);
        const items = Array.isArray(old) ? old.filter(x => x && x.ficId !== ficId && readingTarget(x.ficId))
            .sort((a, b) => Number(pinned.has(b.ficId)) - Number(pinned.has(a.ficId))).slice(0, 39) : [];
        const previous = Array.isArray(old) ? old.find(x => x?.ficId === ficId) : null;
        const workTitle = shortText(title) || shortText(previous?.title);
        if (!workTitle) return false;
        const record = { ficId, title: workTitle, coverUrl: coverUrl ? httpUrl(coverUrl) || previous?.coverUrl || null : previous?.coverUrl || null };
        if (previous?.title === record.title && previous?.coverUrl === record.coverUrl) return true;
        return jsonWrite(store, WORKS_KEY, [record, ...items]);
    }
    function recordReading({ ficId, partId = 'root', partTitle }) {
        if (!readingTarget(ficId, partId)) return false;
        const store = storage('localStorage');
        const old = jsonRead(store, RECENT_KEY);
        const items = Array.isArray(old) ? old.filter(x => x && readingTarget(x.ficId, x.partId)).slice(0, 20) : [];
        const now = Date.now();
        const previous = items.find(x => x.ficId === ficId && x.partId === partId);
        const title = shortText(partTitle) || shortText(previous?.partTitle);
        if (items[0]?.ficId === ficId && items[0]?.partId === partId && items[0].partTitle === title && now - items[0].updatedAt < 3000) return true;
        return jsonWrite(store, RECENT_KEY, [{ ficId, partId, partTitle: title, updatedAt: now }, ...items.filter(x => x.ficId !== ficId)].slice(0, 20));
    }
    // Enrichment must not make an old work look newly read or touch its position.
    function rememberChapterTitle({ ficId, partId, partTitle }) {
        const title = shortText(partTitle);
        if (!title || !readingTarget(ficId, partId)) return false;
        const current = readReadingHistory().find(x => x.ficId === ficId);
        if (!current || current.partId !== partId) return false;
        const store = storage('localStorage'), old = jsonRead(store, RECENT_KEY);
        const items = Array.isArray(old) ? old.filter(x => x && readingTarget(x.ficId, x.partId)) : [];
        const record = items.find(x => x.ficId === ficId && x.partId === partId);
        if (record) record.partTitle = title;
        else items.unshift({ ficId, partId, partTitle:title, updatedAt:current.updatedAt });
        return jsonWrite(store, RECENT_KEY, items.slice(0, 20));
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
    let nativeConnectAttempts = 0;
    let nativeOffline = false;
    let rpcSequence = 0;
    const nativeRequests = new Map();
    function homeState() {
        if (!ficbookUrl(location.href)) return 'error';
        if (document.readyState === 'loading') return 'loading';
        const heading = document.querySelector('h1')?.textContent.trim() || '';
        const title = document.title || '';
        const nativeLayout = !!document.querySelector('.top-bar');
        if (!nativeLayout && (/just a moment|attention required|checking your browser|проверка доступа|проверка безопасности|verify you are human/i.test(title + ' ' + heading) || document.querySelector('#challenge-running,#challenge-form,.cf-challenge'))) return 'challenge';
        const failure = /^(?:\s*(?:http\s*)?[45]\d\d\b|access denied|service unavailable|too many requests|internal server error|page not found|forbidden|bad gateway|gateway timeout|ошибка|сайт.*недоступ|доступ.*(?:ограничен|запрещ[её]н)|страница.*не найдена)/i;
        if (failure.test(heading) || failure.test(title) || (!nativeLayout && failure.test(document.body?.textContent.trim() || ''))) return 'error';
        const root = new URL(location.href).pathname;
        if (['/','/login','/register'].includes(root) && document.getElementById('m3-top-bar') && document.getElementById('m3-bottom-nav') &&
            (nativeLayout || document.querySelector('main')?.textContent.trim())) return 'ready';
        return 'loading';
    }
    function requestNative(action, data = {}) {
        return new Promise((resolve, reject) => {
            if (!nativePort) { reject(new Error('Связь с приложением недоступна')); return; }
            rpcSequence = rpcSequence >= 2147483647 ? 1 : rpcSequence + 1;
            const id = rpcSequence;
            // Publishing a large archive is local storage work, not a network retry.
            const timeout = ['begin','put','finish','download-state'].includes(action) ? 120000 : action === 'image' ? 60000 : action === 'check-site' ? 45000 : 15000;
            const timer = setTimeout(() => { nativeRequests.delete(id); reject(new Error('Приложение не ответило')); }, timeout);
            nativeRequests.set(id, { resolve, reject, timer });
            try { nativePort.postMessage({ type:'offline-request', id, action, data }); }
            catch (error) { clearTimeout(timer); nativeRequests.delete(id); reject(error); }
        });
    }
    let nativeReconnectTimer = null;
    function publishPageState() {
        if (!nativePort || document.readyState === 'loading' || !window.dispatchEvent(new Event('ficbook-native-state', { cancelable:true }))) return;
        try { nativePort.postMessage({ type:'page-state', url:window.location.href, reader:!!document.getElementById('clean-reader-container'), nav:!!document.getElementById('m3-bottom-nav') }); } catch (_) {}
    }
    function restoreNativeReader() {
        const route = readRoute();
        if (!route || route.partId || document.getElementById('clean-reader-container')) return;
        setNavigationIntent(window.location.href);
        window.dispatchEvent(new Event('ficbook-native-restore-reader'));
        if (document.readyState !== 'loading' && !document.querySelector('div#content.js-part-text')) consumeNavigationIntent();
    }
    function connectNative() {
        if (!globalThis.browser?.runtime?.connectNative || nativePort || nativeConnectAttempts >= 3) return;
        nativeConnectAttempts++;
        try {
            const port = browser.runtime.connectNative('ficbook');
            nativePort = port;
            port.onMessage.addListener(message => {
                if (nativePort !== port) return;
                if (message?.type === 'open-profile') {
                    const profile = document.querySelector('#m3-bottom-nav [data-tab="profile"]');
                    if (profile) profile.click(); else window.location.href = 'https://ficbook.net/login';
                    return;
                }
                if (message?.type === 'native-capabilities') {
                    nativeOffline = message.offline === true;
                    window.dispatchEvent(new Event('ficbook-native-ready'));
                    return;
                }
                if (message?.type === 'page-state-request') { publishPageState(); return; }
                if (message?.type === 'network-state' && typeof message.online === 'boolean') {
                    window.dispatchEvent(new CustomEvent('ficbook-network-state', { detail:message.online })); return;
                }
                if (message?.type === 'offline-result') {
                    const request = nativeRequests.get(message.id);
                    if (!request) return;
                    nativeRequests.delete(message.id); clearTimeout(request.timer);
                    if (message.ok === true) request.resolve(message.result); else request.reject(new Error(message.error || 'Не удалось выполнить операцию'));
                    return;
                }
                if (!Number.isSafeInteger(message?.id) || message.id < 1) return;
                if (message.type === 'home-state-request') {
                    try { port.postMessage({type:'home-state-result',id:message.id,url:location.href,state:homeState()}); } catch (_) {}
                    return;
                }
                if (message.type === 'restore-reader' && message.url === window.location.href) { restoreNativeReader(); return; }
                if (message.type === 'health') {
                    if (document.visibilityState === 'visible' && message.restoreReader === true) restoreNativeReader();
                    const uiValid = window.dispatchEvent(new Event('ficbook-native-state', { cancelable:true }));
                    if (document.visibilityState === 'visible') window.dispatchEvent(new Event('ficbook-native-resume'));
                    try { port.postMessage({ type:'health-result', id:message.id, healthy:document.visibilityState === 'visible' && uiValid,
                        url:window.location.href, reader:!!document.getElementById('clean-reader-container'), nav:!!document.getElementById('m3-bottom-nav') }); } catch (_) {}
                    return;
                }
                if (message.type !== 'back') return;
                const handled = document.visibilityState === 'visible' && handleBack();
                try { port.postMessage({ type: 'back-result', id: message.id, handled }); } catch (_) {}
            });
            port.onDisconnect.addListener(() => {
                if (nativePort !== port) return;
                nativePort = null;
                nativeOffline = false;
                for (const request of nativeRequests.values()) { clearTimeout(request.timer); request.reject(new Error('Связь с приложением прервана')); }
                nativeRequests.clear();
                if (document.visibilityState === 'visible' && nativeConnectAttempts < 3) {
                    clearTimeout(nativeReconnectTimer);
                    nativeReconnectTimer = setTimeout(connectNative, 250);
                }
            });
            // A local extension page can connect before the native greeting
            // reaches its listener. Request capabilities after listeners exist.
            port.postMessage({type:'capabilities-request'});
        } catch (_) { nativePort = null; }
    }
    globalThis.FicbookCore = Object.freeze({
        requestNative, publishPageState, homeState, offlineAvailable: () => nativeOffline,
        readRoute, httpUrl, ficbookUrl, clampPct, storage, jsonRead, jsonWrite, remove,
        setNavigationIntent, peekNavigationIntent, consumeNavigationIntent,
        parseHtml, documentUrl, footnoteData, fetchHtml, sanitizeHtml, parseCount, imageUrl, workCoverUrl, rememberWork, recordReading, rememberChapterTitle, readReadingHistory, createBookIcon,
        registerBackHandler, handleBack, focusModal, restoreModalFocus
    });
    connectNative();
    const reconnectOnReturn = () => {
        clearTimeout(nativeReconnectTimer);
        nativeConnectAttempts = 0;
        connectNative();
    };
    window.addEventListener('pageshow', reconnectOnReturn);
    document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(publishPageState));
    window.addEventListener('pageshow', () => requestAnimationFrame(publishPageState));
    document.addEventListener('visibilitychange', () => {
        publishPageState();
        if (document.visibilityState === 'visible') reconnectOnReturn();
        else clearTimeout(nativeReconnectTimer);
    });
})();
