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
            html[data-ficbook-ui-zoom] body :is(input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="image"], [type="submit"], [type="reset"], [type="button"]), select) { min-height:calc(1.4em + 12px) !important; max-height:none !important; }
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
        '.m3-card-top-bar-btn','.m3-card-dock-icon-btn','.m3-resume-banner-close','.m3-resume-dismiss','.m3-zoom-btn','.offline-icon-button'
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
    // Shared UI text size; the story keeps its own reader font preference.
    const UI_SCALE_KEY = 'fb_text_zoom';
    const validUiScale = value => typeof value === 'number' && Number.isFinite(value) && value >= .5 && value <= 2;
    let cachedUiScale = null;
    try { const value = Number(localStorage.getItem(UI_SCALE_KEY)); if (validUiScale(value)) cachedUiScale = value; } catch (_) {}
    let uiScale = cachedUiScale ?? 1, uiScaleNative = false, uiScaleDirty = false, uiScaleRevision = -1, uiScaleSequence = 0, uiScaleFlight = false;
    const textFonts = new Map();
    const excludedText = 'script,style,noscript,svg,math,iframe,.js-part-text,#clean-reader-container #content,[class*="icon-"],.material-icons,.material-symbols-outlined';
    let textFrame = 0;
    function restoreFont(node, entry) {
        for (const property of ['font-size','line-height']) {
            if (entry[property].value) node.style.setProperty(property,entry[property].value,entry[property].priority);
            else node.style.removeProperty(property);
        }
    }
    function scaleInterfaceText() {
        textFrame = 0;
        if (!document.body || (uiScale === 1 && textFonts.size === 0)) return;
        textObserver.disconnect();
        // Measure the original cascade at 100%, in a single synchronous batch.
        // Native px/rem/em fonts and existing calc(scale * size) then scale once.
        for (const [node, entry] of textFonts) {
            if (node.getAttribute('style') !== entry.applied) {
                for (const property of ['font-size','line-height']) {
                    if (node.style.getPropertyValue(property) !== entry.written[property]) entry[property] = {value:node.style.getPropertyValue(property),priority:node.style.getPropertyPriority(property)};
                }
            }
            restoreFont(node,entry);
        }
        textFonts.clear();
        document.documentElement.style.setProperty('--m3-font-scale','1');
        if (uiScale !== 1) {
            const rows = [];
            // Reject the whole story subtree: long chapters must not be scanned on UI updates.
            const walker = document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT,{
                acceptNode: node => !(node instanceof HTMLElement) || node.matches(excludedText) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
            });
            for (let node = document.body; node; node = walker.nextNode()) {
                if (!node.matches('input,textarea,select,option,h1,h2,h3,h4,h5,h6,button,a,label,summary') && !Array.from(node.childNodes).some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim())) continue;
                const font = getComputedStyle(node), size = parseFloat(font.fontSize), line = parseFloat(font.lineHeight);
                if (!Number.isFinite(size) || size <= 0) continue;
                const entry = {written:{}};
                for (const property of ['font-size','line-height']) entry[property] = {value:node.style.getPropertyValue(property),priority:node.style.getPropertyPriority(property)};
                rows.push({node,entry,size,line});
            }
            for (const {node,entry,size,line} of rows) {
                node.style.setProperty('font-size','calc(' + size + 'px * var(--m3-font-scale,1))','important');
                if (Number.isFinite(line)) node.style.setProperty('line-height','calc(' + line + 'px * var(--m3-font-scale,1))','important');
                for (const property of ['font-size','line-height']) entry.written[property] = node.style.getPropertyValue(property);
                entry.applied = node.getAttribute('style'); textFonts.set(node,entry);
            }
        }
        document.documentElement.style.setProperty('--m3-font-scale',String(uiScale));
        textObserver.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style'],attributeOldValue:true});
    }
    function scheduleTextScale() {
        if (!textFrame) textFrame = requestAnimationFrame(scaleInterfaceText);
    }
    const textObserver = new MutationObserver(changes => {
        if (changes.some(change => {
            if (change.type === 'attributes') {
                if (change.target === document.documentElement && change.attributeName === 'style') return false;
                if (change.attributeName === 'style') {
                    if (textFonts.get(change.target)?.applied === change.target.getAttribute('style')) return false;
                    // Transforms, progress widths and colors cannot change typography.
                    const typography = value => (value || '').split(';').filter(rule => /^\s*(?:font(?:-[\w-]+)?|line-height|--[\w-]+)\s*:/.test(rule)).join(';');
                    if (typography(change.oldValue) === typography(change.target.getAttribute('style'))) return false;
                }
            }
            const node = change.target.nodeType === Node.ELEMENT_NODE ? change.target : change.target.parentElement;
            if (node?.matches('style')) return true;
            return !node?.closest(excludedText);
        })) scheduleTextScale();
    });
    function applyUiScale(value) {
        uiScale = value;
        document.documentElement.toggleAttribute('data-ficbook-ui-zoom',value > 1);
        document.documentElement.style.setProperty('--m3-font-scale',String(value));
        try { localStorage.setItem(UI_SCALE_KEY,value.toFixed(2)); } catch (_) {}
        scheduleTextScale();
        window.dispatchEvent(new CustomEvent('ficbook-ui-scale',{detail:value}));
    }
    async function syncUiScale() {
        if (!uiScaleNative || uiScaleFlight || !uiScaleDirty) return;
        uiScaleFlight = true;
        const sequence = uiScaleSequence;
        try {
            const state = await requestNative('ui-scale',{value:uiScale});
            if (sequence === uiScaleSequence) { uiScaleDirty = false; receiveUiScale(state); }
        } catch (_) { /* Keep the local choice; reconnect retries it. */ }
        finally { uiScaleFlight = false; if (sequence !== uiScaleSequence) void syncUiScale(); }
    }
    function receiveUiScale(state) {
        if (!state || !Number.isSafeInteger(state.revision) || state.revision < uiScaleRevision || uiScaleDirty) return;
        uiScaleRevision = state.revision;
        if (validUiScale(state.value)) applyUiScale(state.value);
    }
    function setUiScale(value) {
        if (!validUiScale(value)) return uiScale;
        value = Math.round(value * 100) / 100;
        uiScaleDirty = true; uiScaleSequence++; cachedUiScale = value;
        applyUiScale(value); void syncUiScale(); return value;
    }
    function receiveUiScaleCapabilities(state) {
        uiScaleNative = !!state && Number.isSafeInteger(state.revision);
        if (!uiScaleNative) return;
        if (uiScaleDirty) { void syncUiScale(); return; }
        if (state.value === null && cachedUiScale !== null) {
            // Conditional native migration cannot overwrite an existing preference.
            void requestNative('ui-scale',{value:cachedUiScale,migrate:true}).then(receiveUiScale).catch(() => {});
        } else receiveUiScale(state);
    }
    document.documentElement.toggleAttribute('data-ficbook-ui-zoom',uiScale > 1);
    document.documentElement.style.setProperty('--m3-font-scale',String(uiScale));
    textObserver.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style'],attributeOldValue:true});
    document.addEventListener('DOMContentLoaded',scheduleTextScale);
    document.addEventListener('load',event => { if (event.target.matches?.('link[rel="stylesheet"]')) scheduleTextScale(); },true);
    window.addEventListener('resize',scheduleTextScale);
    window.addEventListener('pageshow',scheduleTextScale);
    window.addEventListener('storage',event => { if (event.key === UI_SCALE_KEY && validUiScale(Number(event.newValue))) applyUiScale(Number(event.newValue)); });
    scheduleTextScale();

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
            const response = await fetch(target, { signal: controller.signal, credentials:globalThis.FicbookDownloadWorker && ficbookUrl(target) ? 'include' : 'same-origin', cache:allowCache ? 'default' : 'no-store', redirect:allowRedirects ? 'follow' : 'error' });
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
    const HIDDEN_READING_KEY = 'fic_resume_hidden_v1';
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
    function readingStatus(value) {
        const text = shortText(value).toLowerCase();
        if (/^(?:finished|заверш[её]н(?:а|о)?|закончен(?:а|о)?)$/.test(text)) return 'finished';
        if (/^(?:ongoing|в процессе)$/.test(text)) return 'ongoing';
        if (/^(?:frozen|заморожен(?:а|о)?)$/.test(text)) return 'frozen';
        return null;
    }
    function workReadingStatus(doc) {
        const badges = [...doc.querySelectorAll('section.fanfic-badges,.fanfic-hat .fanfic-badges,.chapter-info .fanfic-badges')]
            .filter(node => !node.closest('article,.home-promo,.fanfic-promo-carousel'));
        return badges.flatMap(node => [...node.querySelectorAll('.ds-label')]).map(node =>
            node.classList.contains('ds-label-status-finished') ? 'finished' : node.classList.contains('ds-label-status-in-progress') ? 'ongoing' : node.classList.contains('ds-label-status-frozen') ? 'frozen' : readingStatus(node.textContent)).find(Boolean) || null;
    }
    // Only a complete work index may establish the final chapter. Chapter pages,
    // recommendation cards and missing metadata never imply a one-part work.
    function readingIndex(doc, ficId, base = documentUrl(doc)) {
        const hat = doc.querySelector('section.fanfic-hat');
        const list = doc.querySelector('.list-of-fanfic-parts');
        const rows = list ? [...list.querySelectorAll('li.part')] : [];
        const chapters = [], seen = new Set(); let invalid = false;
        for (const row of rows) {
            const link = row.querySelector('a.part-link[href],a[href]');
            const route = link && readRoute(httpUrl(link.getAttribute('href'),base));
            if (!route?.partId || route.ficId !== ficId || seen.has(route.partId)) { invalid = true; continue; }
            seen.add(route.partId); chapters.push({partId:route.partId,title:shortText(link.querySelector('h3,.part-title')?.textContent || link.textContent)});
        }
        const sizes = hat ? [...hat.querySelectorAll('.size,.mb-10')].filter(node => node.matches('.size') || /^\s*Размер\s*:/i.test(node.textContent)) : [];
        const countText = sizes.map(node => node.textContent.replace(/\u00a0/g,' ')).join(' ');
        const match = countText.match(/(\d[\d\s]*)\s+(?:част(?:ь|и|ей)|глав(?:а|ы)?)(?=$|[\s,.])/i);
        const declared = match ? Number(match[1].replace(/\s/g,'')) : null;
        if (!list && hat && declared === 1 && doc.querySelector('div#content.js-part-text')) chapters.push({partId:'root',title:shortText(doc.querySelector('.title-area h2')?.textContent)});
        const status = workReadingStatus(doc);
        return {chapters,status,complete:!!hat && !invalid && chapters.length > 0 && declared === chapters.length,
            canAdvance:!invalid && chapters.length > 0 && (declared === null || declared === chapters.length)};
    }
    // Persist only the current neighbour and verified final chapter, not another
    // chapter cache. Reader/offline code already owns the complete chapter list.
    function rememberReadingIndex({ficId,chapters,partId,status,complete,canAdvance = true,checkedAt}) {
        if (!readingTarget(ficId) || !Array.isArray(chapters) || !chapters.length) return false;
        const store = storage('localStorage'), metadata = jsonRead(store,WORKS_KEY);
        const work = Array.isArray(metadata) ? metadata.find(item => item?.ficId === ficId) : null;
        if (!work) return false;
        const list = chapters.map(ch => ({partId:ch.partId || ch.id || 'root',title:shortText(ch.title)}));
        if (list.some(ch => !readingTarget(ficId,ch.partId)) || new Set(list.map(ch => ch.partId)).size !== list.length) return false;
        const current = partId || store?.getItem('fic_last_active_' + ficId) || list[0].partId;
        const position = list.findIndex(ch => ch.partId === current), next = canAdvance && position >= 0 ? list[position+1] : null;
        const previous = work.readingIndex;
        const verified = typeof complete === 'boolean' ? complete : previous?.complete === true && previous.lastPartId === list.at(-1).partId;
        const index = {partId:current,nextPartId:next?.partId || null,nextTitle:next?.title || '',lastPartId:verified ? list.at(-1).partId : null,
            complete:verified,status:status === undefined ? previous?.status || null : readingStatus(status),checkedAt:checkedAt ?? Date.now()};
        if (JSON.stringify(previous) === JSON.stringify(index)) return true;
        work.readingIndex = index; return jsonWrite(store,WORKS_KEY,metadata);
    }
    function hiddenReading() {
        const items = jsonRead(storage('localStorage'),HIDDEN_READING_KEY);
        return Array.isArray(items) ? items.filter(item => item && readingTarget(item.ficId) && Number.isFinite(item.updatedAt)).slice(0,100) : [];
    }
    function hideReading(ficId) {
        if (!readingTarget(ficId)) return false;
        return jsonWrite(storage('localStorage'),HIDDEN_READING_KEY,[{ficId,updatedAt:Date.now()},...hiddenReading().filter(item => item.ficId !== ficId)].slice(0,100));
    }
    function restoreReading(ficId) {
        const items = hiddenReading();
        return !items.some(item => item.ficId === ficId) || jsonWrite(storage('localStorage'),HIDDEN_READING_KEY,items.filter(item => item.ficId !== ficId));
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
        const record = { ...(previous?.readingIndex ? {readingIndex:previous.readingIndex} : {}), ficId, title: workTitle, coverUrl: coverUrl ? httpUrl(coverUrl) || previous?.coverUrl || null : previous?.coverUrl || null };
        if (previous?.title === record.title && previous?.coverUrl === record.coverUrl) return true;
        return jsonWrite(store, WORKS_KEY, [record, ...items]);
    }
    function recordReading({ ficId, partId = 'root', partTitle, updatedAt, restored = false, chapters }) {
        if (!readingTarget(ficId, partId)) return false;
        const store = storage('localStorage');
        const old = jsonRead(store, RECENT_KEY);
        const items = Array.isArray(old) ? old.filter(x => x && readingTarget(x.ficId, x.partId)).slice(0, 20) : [];
        let now = Number.isFinite(updatedAt) && updatedAt >= 0 ? Math.min(updatedAt,Date.now()) : Date.now();
        if (restored) now = Math.max(now,items.find(item => item.ficId === ficId)?.updatedAt || 0);
        if (!restored) restoreReading(ficId);
        if (Array.isArray(chapters) && chapters.length) {
            const storedMetadata = jsonRead(store,WORKS_KEY);
            const metadata = Array.isArray(storedMetadata) ? storedMetadata.find(item => item?.ficId === ficId) : null;
            if (metadata?.readingIndex?.partId !== partId) rememberReadingIndex({ficId,partId,chapters,checkedAt:metadata?.readingIndex?.checkedAt});
        }
        const previous = items.find(x => x.ficId === ficId && x.partId === partId);
        const title = shortText(partTitle) || shortText(previous?.partTitle);
        if (items[0]?.ficId === ficId && items[0]?.partId === partId && items[0].partTitle === title && now - items[0].updatedAt < 3000) return true;
        return jsonWrite(store, RECENT_KEY, [{ ficId, partId, partTitle: title, updatedAt: now }, ...items.filter(x => x.ficId !== ficId)].slice(0, 20));
    }
    // Enrichment must not make an old work look newly read or touch its position.
    function rememberChapterTitle({ ficId, partId, partTitle }) {
        const title = shortText(partTitle);
        if (!title || !readingTarget(ficId, partId)) return false;
        const current = readReadingHistory({continuationsOnly:true}).find(x => x.ficId === ficId);
        if (!current || current.partId !== partId) return false;
        const store = storage('localStorage'), old = jsonRead(store, RECENT_KEY);
        const items = Array.isArray(old) ? old.filter(x => x && readingTarget(x.ficId, x.partId)) : [];
        const record = items.find(x => x.ficId === ficId && x.partId === partId);
        if (record) record.partTitle = title;
        else items.unshift({ ficId, partId, partTitle:title, updatedAt:current.updatedAt });
        return jsonWrite(store, RECENT_KEY, items.slice(0, 20));
    }
    function readReadingHistory({continuationsOnly = false} = {}) {
        const store = storage('localStorage');
        const recent = jsonRead(store, RECENT_KEY);
        const metadata = jsonRead(store, WORKS_KEY);
        const hidden = hiddenReading();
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
        const seen = new Set(), result = [], waiting = [];
        for (const item of candidates) {
            if (seen.has(item.ficId)) continue;
            seen.add(item.ficId);
            let saved;
            try { saved = store.getItem('fic_pos_' + item.ficId + '_' + item.partId); } catch (_) { continue; }
            const pct = Number(saved);
            if (saved === null || saved.trim() === '' || !Number.isFinite(pct) || pct < 0 || pct > 1) continue;
            const meta = Array.isArray(metadata) ? metadata.find(x => x?.ficId === item.ficId) : null;
            const index = meta?.readingIndex, ended = pct === 1;
            const next = ended && index?.partId === item.partId && index.nextPartId && readingTarget(item.ficId,index.nextPartId);
            const last = ended && index?.complete === true && index.lastPartId === item.partId;
            const state = next ? 'next' : last && index.status === 'finished' ? 'finished' : last && ['ongoing','frozen'].includes(index.status) ? 'waiting' : 'reading';
            let resumePct = pct;
            if (next) {
                const savedNext = store.getItem('fic_pos_' + item.ficId + '_' + index.nextPartId);
                const value = savedNext === null || savedNext.trim() === '' ? 0 : Number(savedNext);
                resumePct = Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0;
            }
            const record = { ...item, partTitle: shortText(item.partTitle), url: readingTarget(item.ficId, item.partId), pct,
                title: shortText(meta?.title) || 'Сохранённая работа', coverUrl: meta?.coverUrl ? httpUrl(meta.coverUrl) : null,
                state, resumeUrl:state === 'waiting' ? readingTarget(item.ficId) : next || readingTarget(item.ficId,item.partId),resumePct,nextTitle:next ? shortText(index.nextTitle) : '',
                workStatus:index?.status || null,indexCheckedAt:index?.checkedAt || 0,
                hidden:hidden.some(mark => mark.ficId === item.ficId && mark.updatedAt >= item.updatedAt) };
            if (continuationsOnly && (record.hidden || record.state === 'finished')) continue;
            if (continuationsOnly && record.state === 'waiting') { if (waiting.length < 20) waiting.push(record); continue; }
            result.push(record);
            if (result.length === 20) break;
        }
        return continuationsOnly ? [...result,...waiting].slice(0,20) : result;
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
    let nativeOffline = false, nativeBackgroundDownloads = false, backgroundDownloadState = null;
    let rpcSequence = 0;
    const nativeRequests = new Map();
    function homeState(restore = false) {
        if (!ficbookUrl(location.href)) return 'error';
        if (document.readyState === 'loading') return 'loading';
        const heading = document.querySelector('h1')?.textContent.trim() || '';
        const title = document.title || '';
        const nativeLayout = !!document.querySelector('.top-bar');
        if (!nativeLayout && (/just a moment|attention required|checking your browser|проверка доступа|проверка безопасности|verify you are human/i.test(title + ' ' + heading) || document.querySelector('#challenge-running,#challenge-form,.cf-challenge'))) return 'challenge';
        const failure = /^(?:\s*(?:http\s*)?[45]\d\d\b|access denied|service unavailable|too many requests|internal server error|page not found|forbidden|bad gateway|gateway timeout|ошибка|сайт.*недоступ|доступ.*(?:ограничен|запрещ[её]н)|страница.*не найдена)/i;
        if (failure.test(heading) || failure.test(title) || (!nativeLayout && failure.test(document.body?.textContent.trim() || ''))) return 'error';
        if (restore && readRoute()) {
            const style=document.getElementById('ficbook-m3-reader-styles');
            const mounted=document.getElementById('m3-book-card-root') || (document.getElementById('clean-reader-container') && document.getElementById('m3-fab'));
            return mounted && style?.sheet && !style.sheet.disabled && !document.getElementById('m3-anti-fouc-shield') &&
                window.dispatchEvent(new Event('ficbook-native-state',{cancelable:true})) ? 'ready' : 'loading';
        }
        const root = new URL(location.href).pathname;
        if ((restore || ['/','/login','/register'].includes(root)) && (nativeLayout || document.querySelector('main')?.textContent.trim()) &&
            globalThis.FicbookHome?.prepare?.()===true) return 'ready';
        return 'loading';
    }
    function requestNative(action, data = {}) {
        return new Promise((resolve, reject) => {
            if (!nativePort) { reject(new Error('Связь с приложением недоступна')); return; }
            rpcSequence = rpcSequence >= 2147483647 ? 1 : rpcSequence + 1;
            const id = rpcSequence;
            // Publishing a large archive is local storage work, not a network retry.
            const timeout = ['begin','put','finish','download-state'].includes(action) ? 120000 : ['image','download-page'].includes(action) ? 60000 : action === 'check-site' ? 45000 : 15000;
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
            const port = browser.runtime.connectNative(globalThis.FicbookDownloadWorker ? 'ficbook_downloads' : 'ficbook');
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
                    nativeBackgroundDownloads = message.backgroundDownloads === true;
                    if (message.downloads) receiveBackgroundDownloadState(message.downloads);
                    receiveUiScaleCapabilities(message.uiScale);
                    window.dispatchEvent(new Event('ficbook-native-ready'));
                    return;
                }
                if (message?.type === 'background-download-state') { receiveBackgroundDownloadState(message.state); return; }
                if (globalThis.FicbookDownloadWorker && message?.type === 'download-command') { window.dispatchEvent(new CustomEvent('ficbook-worker-command',{detail:message})); return; }
                if (message?.type === 'ui-scale') { receiveUiScale(message.state); return; }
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
                    try { port.postMessage({type:'home-state-result',id:message.id,url:location.href,state:homeState(message.restore===true)}); } catch (_) {}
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
                nativeBackgroundDownloads = false;
                window.dispatchEvent(new Event('ficbook-native-disconnected'));
                uiScaleNative = false;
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
    function receiveBackgroundDownloadState(state) {
        if (!state || !Number.isSafeInteger(state.revision) || state.revision < 0 || state.revision < (backgroundDownloadState?.revision ?? -1)) return;
        backgroundDownloadState = Object.freeze({...state});
        window.dispatchEvent(new CustomEvent('ficbook-background-download-state',{detail:{...state}}));
    }
    function postWorkerMessage(message) {
        if (!globalThis.FicbookDownloadWorker || !nativePort) return false;
        try { nativePort.postMessage(message); return true; } catch (_) { return false; }
    }
    globalThis.FicbookCore = Object.freeze({
        getUiScale: () => uiScale, setUiScale,
        postWorkerMessage, backgroundDownloadsAvailable: () => nativeBackgroundDownloads, backgroundDownloadState: () => backgroundDownloadState && {...backgroundDownloadState},
        requestNative, publishPageState, homeState, offlineAvailable: () => nativeOffline,
        readRoute, httpUrl, ficbookUrl, clampPct, storage, jsonRead, jsonWrite, remove,
        setNavigationIntent, peekNavigationIntent, consumeNavigationIntent,
        workReadingStatus, readingIndex, rememberReadingIndex, hideReading, restoreReading,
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
