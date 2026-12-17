(() => {
    'use strict';

    const path = window.location.pathname;
    // Reader owns every recognized work/chapter route, including slug roots.
    if (globalThis.FicbookCore?.readRoute()) return;
    if (globalThis.FicbookHome) return;
    globalThis.FicbookHome = true;

    // Shared Core forces the site theme before routing and before the site initializes.

    // ─── localStorage helpers ────────────────────────────────────────────────────
    const SETTINGS_KEYS = {
        promo:          'fb_hide_promo',
        categories:     'fb_hide_categories',
        hotWorks:       'fb_hide_hot_works',
        hotRequests:    'fb_hide_hot_requests',
        promoCarousels: 'fb_hide_promo_carousels',
        footer:         'fb_hide_footer',
    };

    function isHidden(key) {
        try { return localStorage.getItem(key) === '1'; } catch (_) { return false; }
    }
    function setHidden(key, val) {
        try { localStorage.setItem(key, val ? '1' : '0'); } catch (_) {}
    }

    // Дефолты — применяются только если ключ ещё не задан пользователем.
    try {
        if (localStorage.getItem(SETTINGS_KEYS.footer) === null) {
            localStorage.setItem(SETTINGS_KEYS.footer, '1');
        }
        if (localStorage.getItem(SETTINGS_KEYS.promoCarousels) === null) {
            localStorage.setItem(SETTINGS_KEYS.promoCarousels, '1');
        }
    } catch (_) {}

    // ─── CSS ─────────────────────────────────────────────────────────────────────
    const style = document.createElement('style');
    style.id = 'ficbook-home-cleanup';
    style.textContent = `
        /* ── M3 скругления — переопределяем радиус-токены глобально ── */
        :root {
            --m3-font-scale: 1;
            --radius-4: 10px !important;
            --radius-6: 12px !important;
            --radius-8: 14px !important;
            /* ── M3 цветовые токены (совпадают с ficbook_reader.js) ── */
            --md-surface: #000000;
            --md-surface-container: #1B1B1B;
            --md-surface-container-high: #2B2B2B;
            --md-primary: #D0BCFF;
            --md-primary-container: #4F378B;
            --md-on-primary-container: #EADDFF;
            --md-on-surface: #E6E1E5;
            --md-on-surface-variant: #9E9E9E;
            --md-on-surface-muted: #938F99;
            --md-secondary: #CEB8FF;
            --md-outline: #79747E;
            --md-outline-variant: #49454F;
            --md-surface-nav: #1B1B1B;
            --md-surface-tint: #2A2A3E;
            --md-surface-tint-high: #32324A;
            --md-surface-tint-active: #3D3558;
            --md-error: #FFB4AB;
        }
        html:has(#m3-top-bar) :target { scroll-margin-top:56px; }
        .m3-disclosure-toggle { display:flex; align-items:center; gap:12px; width:100%; min-height:44px; margin:8px 0; padding:12px; box-sizing:border-box; border:1px solid var(--md-outline-variant); border-radius:12px; background:var(--md-surface-container); color:var(--md-on-surface); font:500 14px system-ui,sans-serif; text-align:left; cursor:pointer; }
        .m3-disclosure-toggle:focus-visible { outline:2px solid var(--md-primary); outline-offset:2px; }
        .m3-disclosure-toggle > span:first-child { flex:1; min-width:0; }
        .m3-disclosure-summary { display:block; margin-top:4px; color:var(--md-on-surface-variant); font-size:12px; overflow-wrap:anywhere; }
        .m3-disclosure-toggle > svg { width:20px; height:20px; flex:none; fill:currentColor; }
        .m3-disclosure-toggle[aria-expanded="true"] > svg { transform:rotate(180deg); }
        [data-m3-disclosure][data-m3-collapsed="true"] { display:none !important; }
        [data-m3-disclosure="filters"] :is(input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select, textarea) { border-radius:12px !important; }
        /* Recognized compact sections share the content column instead of reserving a desktop sidebar. */
        .page-with-sidebar:has(> [data-m3-disclosure]),
        .page-with-sidebar:has(> :first-child [data-m3-disclosure]) { grid-template-columns:minmax(0,1fr) !important; }
        @media (min-width:768px) {
            .page-with-sidebar:has(> [data-m3-disclosure="filters"]),
            .page-with-sidebar:has(> :first-child [data-m3-disclosure="filters"]) { grid-template-columns:var(--sidebar-width,275px) minmax(0,1fr) !important; }
            .page-with-sidebar > .m3-disclosure-toggle:has(+ [data-m3-disclosure="filters"]),
            .page-with-sidebar > :first-child .m3-disclosure-toggle:has(+ [data-m3-disclosure="filters"]) { display:none !important; }
        }
        /* Острые элементы с хардкодом радиуса */
        .tag, .pairing-link { border-radius: 8px !important; }
        .fanfic-hat-body { border-radius: 16px !important; }
        .fanfic-promo-carousel { border-radius: 16px !important; }

        /* ── Глобальная замена серых токенов сайта на M3 палитру ── */
        .dark-theme,
        .dark-theme[data-v-60e7ba6e],
        .dark-theme[data-v-aecb2001],
        .dark-theme[data-v-b6a3bbec] {
            --primary-0: var(--md-surface-container) !important;
            --primary-1: var(--md-surface-container-high) !important;
            --primary-2: #141414 !important;
            --primary-3: var(--md-surface-container) !important;
            --primary-4: var(--md-primary-container) !important;
            --primary-light: var(--md-surface-container) !important;
            --content-box-background: var(--md-surface-container) !important;
            --night-background-secondary-color: var(--md-surface-container) !important;
            /* Светло-серый для рамок/hover в коллекциях и других компонентах */
            --gray-lighter-color: var(--md-surface-container-high) !important;
            --gray-light-color: var(--md-surface-container-high) !important;
        }
        /* Хардкод фонов не через переменные */
        .dark-theme .fanfic-inline,
        .dark-theme .nav-info ul a,
        .dark-theme .subscription-plan,
        .dark-theme .find-form .form-group .sub-category,
        .dark-theme .present-thumb,
        .dark-theme .if-you-were-premium,
        .dark-theme .support-thumb,
        .dark-theme .ProseMirror .footnote-tooltip,
        .dark-theme .part_text .footnote-tooltip {
            background-color: var(--md-surface-container) !important;
        }
        .dark-theme .panel { background-color: var(--md-surface-container) !important; }
        /* Кнопка "начать читать" */
        .dark-theme .chapter-info .start-reading { background-color: var(--md-primary-container) !important; color: var(--md-on-primary-container) !important; }
        .dark-theme .chapter-info .start-reading:hover,
        .dark-theme .chapter-info .start-reading:focus { background-color: var(--md-primary-container) !important; }
        /* Кнопки btn-default */
        .dark-theme .btn-default, .dark-theme a.btn-default { background-color: var(--md-surface-container-high) !important; color: var(--md-on-surface-variant) !important; border-color: rgba(255,255,255,0.12) !important; }
        .dark-theme .btn-default:hover, .dark-theme a.btn-default:hover,
        .dark-theme .btn-default:focus, .dark-theme a.btn-default:focus { background-color: var(--md-primary-container) !important; color: var(--md-on-surface) !important; }
        .dark-theme .btn-default.active, .dark-theme a.btn-default.active { background-color: var(--md-primary-container) !important; color: var(--md-on-surface) !important; }
        /* Выбор количества */
        .dark-theme .select-amount { background: var(--md-surface-container-high) !important; border-color: rgba(255,255,255,0.12) !important; }
        .dark-theme .select-amount.active, .dark-theme .select-amount:hover,
        .dark-theme .select-amount:focus { background: var(--md-primary-container) !important; color: var(--md-on-surface) !important; }
        /* Поисковый инпут — сейчас бежевый #d8d4ca, делаем тёмным */
        .dark-theme #searchDiv .search-input { background-color: var(--md-surface-container) !important; color: var(--md-on-surface-variant) !important; border-color: rgba(255,255,255,0.12) !important; }
        /* Кнопка монет при hover */
        .dark-theme .coins-counter button:hover { background: var(--md-primary-container) !important; color: var(--md-on-surface) !important; }
        /* Промо карусель — коричневая через --secondary-1, не покрывается --primary-* */
        .dark-theme .fanfic-promo-carousel { background: var(--md-surface-container) !important; }
        /* Прочитанный фанфик — более специфичный селектор перебивает наш .fanfic-inline */
        .dark-theme .fanfic-inline.fanfic-block-read,
        .dark-theme article.block.fanfic-block-read { background-color: var(--md-surface-container) !important; }
        /* Hover акцентной кнопки — серый */
        .dark-theme .btn-primary:hover, .dark-theme .btn-primary:focus,
        .dark-theme .btn-primary:active, .dark-theme a.btn-primary:hover,
        .dark-theme a.btn-primary:focus, .dark-theme a.btn-primary:active { background-color: var(--md-primary-container) !important; border-color: var(--md-primary-container) !important; color: var(--md-on-surface) !important; }
        /* Кнопка "Показать все" в поиске */
        .dark-theme #searchDiv .common-search .show-all-button { background-color: var(--md-surface-container-high) !important; color: var(--md-on-surface-variant) !important; }
        /* Hover/active в боковой навигации — коричневый */
        .dark-theme .nav-info ul a:hover { background-color: var(--md-primary-container) !important; color: var(--md-primary) !important; }
        /* Плашка "Прочитано" */
        .dark-theme .read-notification .read-decoration-text { background-color: var(--md-primary-container) !important; color: var(--md-primary) !important; border-color: rgba(255,255,255,0.12) !important; border-radius: 9999px !important; }
        /* Фон за иконками платёжных систем */
        .dark-theme .payment-option-container img { background: var(--md-surface-container-high) !important; border-radius: 8px !important; }
        /* Активный пункт в боковой навигации — коричневый хардкод */
        .dark-theme .nav-info ul li.active a { background-color: var(--md-primary-container) !important; color: var(--md-primary) !important; }
        /* Стрелочка-треугольник после кнопки "Показать все" */
        .dark-theme #searchDiv .common-search .show-all-button:after { border-left-color: var(--md-surface-container-high) !important; }
        /* Заголовок блока rkl — серый текст */
        .dark-theme .rkl-block .rkl-block-head { color: var(--md-on-surface-muted) !important; }
        /* Колесо фортуны — кастомная переменная не через --primary-* */
        .dark-theme .wheel-of-fortune-modal-frame.dialog-frame-root { --back-main: var(--md-surface-container) !important; }
        /* Vue-диалоги (dialog-frame-root) — прямой фон, не через переменную */
        .dark-theme .dialog-frame-root:not(.wheel-of-fortune-modal-frame) { background-color: var(--md-surface-container-high) !important; }
        /* SVG иконки внутри btn-default при hover/active становятся тёмными — невидимы на нашем фоне */
        .dark-theme .btn-default:hover svg, .dark-theme .btn-default:focus svg,
        .dark-theme .btn-default.active svg, .dark-theme a.btn-default:hover svg,
        .dark-theme a.btn-default:focus svg, .dark-theme a.btn-default.active svg { color: var(--md-on-surface) !important; }

        .js-fb-ad-slot, .fb-ad-slot, [class*="tds-sticky"],
        [id*="ad_container"], #sticky_container_BOTTOM,
        .sticky-bottom-block, #toTop, .global-banner-2 { display: none !important; }

        html { background-color: #141414 !important; color: var(--md-on-surface-variant) !important; }
        body { background-color: #141414 !important; color: #E0E0E0 !important; }
        .main-holder, main { background-color: #141414 !important; color: var(--md-on-surface-variant) !important; }
        body { padding-bottom: calc(48px + env(safe-area-inset-bottom, 0px)) !important; }

        /* ── Оригинальная шапка — полностью скрыта ── */
        .header-holder,
        .header-holder.js-collapsible {
            display: none !important;
        }

        /* ── top-bar ficbook — полностью скрыт, элементы перемещены ── */
        .top-bar { display: none !important; }

        /* ── book-inner — тёмный фон (раньше давался через header-holder) ── */
        .book-inner {
            background: #141414 !important;
            color: var(--md-on-surface-variant) !important;
        }
        .book-inner a { color: var(--md-secondary) !important; }

        /* ── M3 top bar with expandable section navigation ── */
        html:has(#m3-top-bar) body{margin:0!important;}
        #m3-top-bar {
            position: sticky; top: 0; left: 0; right: 0;
            z-index: 100;
            background: var(--md-surface-nav);
            border-bottom: 1px solid rgba(255,255,255,0.08);
            display: grid; align-items: center;
            grid-template-columns: minmax(0, 1fr) auto;
            grid-template-rows: 1fr;
            height: 48px;
            padding: 0 8px;
            gap: 0 6px;
            box-sizing: border-box;
        }

        #m3-sections-toggle {
            grid-column: 1; grid-row: 1;
            justify-self: start; max-width: 100%; appearance: none;
            width:100%;box-sizing:border-box;
            display: flex; align-items: center; gap: 8px;
            min-width: 0; min-height: 44px; padding: 0 8px;
            border: 0; border-radius: 12px;
            color: var(--md-on-surface);
            font: 600 calc(var(--m3-font-scale, 1) * 16px) system-ui, sans-serif;
            text-align: left; cursor: pointer; touch-action: manipulation;
            -webkit-tap-highlight-color: transparent;
        }
        #m3-sections-toggle,
        #m3-sections-toggle:hover,
        #m3-sections-toggle:focus,
        #m3-sections-toggle:active { background: transparent !important; box-shadow: none !important; }
        #m3-sections-toggle:focus-visible { outline: 2px solid var(--md-primary); outline-offset: -2px; }
        .m3-sections-title { flex:0 1 auto;min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .m3-sections-chevron { display: flex; flex-shrink: 0; }
        .m3-sections-chevron svg { width: 22px; height: 22px; fill: currentColor; transition: transform 0.2s; }
        #m3-sections-toggle[aria-expanded="true"] .m3-sections-chevron svg { transform: rotate(180deg); }
        @media (prefers-reduced-motion: reduce) { .m3-sections-chevron svg { transition: none; } }

        #m3-chips-row {
            position: absolute; top: 100%; left: 0; right: 0; z-index: 1; min-width: 0;
            display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px; padding: 12px 8px; box-sizing: border-box;
            background: var(--md-surface-nav);
            border-bottom: 1px solid rgba(255,255,255,0.08);
            border-radius: 0 0 16px 16px;
            box-shadow: 0 12px 24px rgba(0,0,0,0.28);
            max-height: 50vh; overflow-y: auto; overscroll-behavior: contain;
        }
        #m3-chips-row[hidden] { display: none !important; }
        #m3-chips-row .m3-chip {
            display: flex; align-items: center; justify-content: center;
            min-height: 44px; height: auto; padding: 10px 12px;
            font-size: calc(var(--m3-font-scale, 1) * 14px); line-height: 1.4;
            white-space: normal; overflow-wrap: anywhere; overflow: visible; text-overflow: clip;
        }

        /* ── Кнопки перемещены в #m3-search-row — делаем их видимыми ── */
        #m3-search-row .site-search,
        #m3-search-row .d-contents,
        #m3-search-row .notifications-dropdown,
        #m3-search-row .v-dropdown-menu-toggle:not(.notifications-dropdown-content *),
        #m3-search-row .btn-top-bar:not(.notifications-dropdown-content *),
        #m3-search-row .site-search-toggle:not(.notifications-dropdown-content *) {
            display: flex !important; align-items: center !important;
            visibility: visible !important; opacity: 1 !important;
        }
        /* Кнопки в search-row — единый стиль */
        #m3-search-row .v-dropdown-menu-toggle:not(.notifications-dropdown-content *),
        #m3-search-row .site-search-toggle:not(.notifications-dropdown-content *),
        #m3-search-row .btn-top-bar:not(.notifications-dropdown-content *) {
            background: none !important;
            border: none !important;
            padding: 6px !important;
            cursor: pointer !important;
            color: var(--md-on-surface-variant) !important;
            border-radius: 8px !important;
            box-shadow:none !important;
            -webkit-tap-highlight-color:transparent;
            position:relative !important;justify-content:center !important;
        }
        #m3-search-row .v-dropdown-menu-toggle:not(.notifications-dropdown-content *):active,
        #m3-search-row .site-search-toggle:not(.notifications-dropdown-content *):active,
        #m3-search-row .btn-top-bar:not(.notifications-dropdown-content *):active {
            background: transparent !important;
        }
        #m3-search-row :is(.v-dropdown-menu-toggle,.site-search-toggle,.btn-top-bar):not(.notifications-dropdown-content *):is(:hover,:focus) {
            background:transparent !important;box-shadow:none !important;
        }
        #m3-search-row :is(.v-dropdown-menu-toggle,.site-search-toggle,.btn-top-bar):not(.notifications-dropdown-content *):not(:disabled):not([aria-disabled="true"])[data-m3-icon-pressed] svg {
            fill:var(--md-primary) !important;color:var(--md-primary) !important;
        }
        #m3-sections-toggle[data-m3-icon-pressed] .m3-sections-chevron svg {fill:var(--md-primary);}
        #m3-search-row svg:not(.notifications-dropdown-content *) { fill: var(--md-on-surface-variant) !important; width: 22px !important; height: 22px !important;flex-shrink:0; }
        /* Бейджи уведомлений */
        #m3-search-row .top-bar-badge:not(.notifications-dropdown-content *),
        #m3-search-row .count-badge:not(.notifications-dropdown-content *),
        #m3-notifications-slot .notifications-badge:not(.notifications-dropdown-content *) {
            position:absolute !important;top:5px !important;right:9px !important;left:auto !important;margin:0 !important;transform:none!important;
            min-width:14px;height:calc(14px * var(--m3-font-scale,1));box-sizing:border-box;padding:0 3px;font:calc(9px * var(--m3-font-scale,1))/calc(14px * var(--m3-font-scale,1)) system-ui,sans-serif !important;text-align:center;align-items:center;justify-content:center;
            background: var(--md-primary) !important;
            color: var(--md-surface-nav) !important;
            border-radius: 9999px !important;
        }
        /* Keep one native total counter; important categories remain available in the popup. */
        #m3-search-row .top-bar-badge:has(>.count-badge):not(.notifications-dropdown-content *) {
            min-width:0;height:auto;padding:0;background:transparent!important;border-radius:0!important;
        }
        #m3-search-row .top-bar-badge>.count-badge:not(.notifications-dropdown-content *) {
            position:relative!important;top:auto!important;right:auto!important;left:auto!important;flex:0 0 auto;
        }
        #m3-notifications-slot .top-bar-badge>.important-badge:not(.notifications-dropdown-content *) {display:none!important;}
        #m3-search-row .top-bar-badge .count-plus{font:inherit!important;}
        /* Native search keeps its controls and Vue state, but its popup has viewport bounds at every breakpoint. */
        #m3-search-row .site-search-panel { display: none !important; }
        #m3-search-row .site-search.is-open .site-search-panel {
            display:flex !important;flex-direction:column !important;position:fixed !important;
            top:48px !important;right:8px !important;left:8px !important;bottom:auto !important;
            width:auto !important;min-width:0 !important;max-width:600px !important;
            margin:0 0 0 auto !important;padding:12px !important;box-sizing:border-box !important;transform:none !important;
            max-height:calc(100vh - 112px);max-height:calc(100dvh - 112px);overflow:auto;overscroll-behavior:contain;
            background:var(--md-surface-container) !important;border:1px solid var(--md-outline-variant) !important;
            border-radius:12px !important;box-shadow:0 8px 24px rgba(0,0,0,0.6) !important;z-index:500 !important;
        }
        #m3-search-row .site-search-input-row { width:100%;min-width:0;min-height:44px;flex-shrink:0;box-sizing:border-box; }
        #m3-search-row .site-search-input { width:0;min-width:0;flex:1 1 0%; }
        /* Placeholder кнопки поиска — держит место пока Vue не смонтировал .site-search */
        #m3-search-placeholder {
            width: 44px; height: 44px;
            display: flex; align-items: center; justify-content: center;
            flex-shrink: 0;
        }
        #m3-search-placeholder svg { fill: var(--md-on-surface-variant); width: 22px; height: 22px; }

        /* ── Поиск + уведомления — правая часть, фиксированная */
        #m3-search-row {
            grid-column: 2; grid-row: 1;
            flex-shrink: 0;
            display:grid;grid-template-columns:repeat(3,44px);grid-template-rows:44px;
            align-items:center;width:132px;min-width:132px;gap:0;
        }
        #m3-search-row .m3-nav-slot{display:grid;place-items:center;width:44px;height:44px;min-width:0;grid-row:1;position:relative;}
        #m3-search-slot{grid-column:1}#m3-notifications-slot{grid-column:2}
        #m3-downloads-placeholder,#m3-downloads-button{grid-column:3;grid-row:1;width:44px;height:44px;box-sizing:border-box;}
        #m3-search-row:has(#m3-downloads-button) #m3-downloads-placeholder{visibility:hidden;}
        #m3-search-row .m3-nav-slot>*{grid-column:1;grid-row:1;}
        #m3-search-row .m3-nav-placeholder{display:grid;place-items:center;width:44px;height:44px;pointer-events:none;position:relative;z-index:0;}
        #m3-search-row .m3-nav-placeholder,#m3-search-row .m3-nav-placeholder *{pointer-events:none!important;}
        #m3-search-row .m3-nav-slot:has([data-m3-icon-pressed])>.m3-nav-placeholder svg{fill:var(--md-primary)!important;color:var(--md-primary)!important;}
        #m3-search-row .m3-nav-placeholder[hidden]{display:none!important;}
        #m3-search-row .m3-nav-slot>:is(.site-search,.d-contents,.notifications-dropdown,a.btn-top-bar){width:44px;height:44px;min-width:0;flex-shrink:0;box-sizing:border-box;position:relative;background:transparent!important;}
        /* Permanent app glyphs stay visible; native glyphs retain their DOM,
           layout and event targets. Popup icons and counters remain native. */
        #m3-search-row .m3-nav-slot>:is(.site-search,.d-contents,.notifications-dropdown,a.btn-top-bar) :is(svg,i,img):not(:is(.site-search-panel,.search-dropdown,.dropdown-menu,.notifications-dropdown-content,.top-bar-badge,.count-badge,.notifications-badge,.badge,[role="menu"],[role="listbox"],[role="dialog"]) *){opacity:0!important;}
        #m3-search-row :is(.v-dropdown-menu-toggle,.site-search-toggle,.btn-top-bar):not(.notifications-dropdown-content *){width:44px;height:44px;min-width:44px;box-sizing:border-box;flex-shrink:0;}
        #m3-search-row .v-dropdown-menu-toggle:not(button,a):not(.notifications-dropdown-content *){padding:0!important;}
        #m3-search-row :is(button,a):is(.v-dropdown-menu-toggle,.site-search-toggle,.btn-top-bar):not(.notifications-dropdown-content *){overflow:clip;white-space:nowrap;}
        /* Keep the popup out of the 44px slot layout and independent of its nested wrappers. */
        #m3-notifications-slot .notifications-dropdown-content {
            position:fixed!important;top:48px!important;right:8px!important;left:8px!important;bottom:auto!important;
            width:auto!important;min-width:0!important;max-width:420px!important;
            margin:0 0 0 auto!important;box-sizing:border-box!important;transform:none!important;
            max-height:calc(100vh - 56px);max-height:calc(100dvh - 56px);overflow-y:auto;z-index:500;
        }

        .m3-chip {
            flex: 1; min-width: 0;
            display: block;
            padding: 0 4px;
            line-height: 32px;
            height: 32px;
            border-radius: 20px;
            background: var(--md-surface-tint);
            border: 1px solid rgba(255,255,255,0.10);
            color: var(--md-on-surface-variant);
            font-size: calc(var(--m3-font-scale, 1) * 12px); font-weight: 500;
            font-family: system-ui, -apple-system, sans-serif;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            text-decoration: none;
            text-align: center;
            -webkit-tap-highlight-color: transparent;
            touch-action: manipulation;
            transition: color 0.15s, background 0.15s, border-color 0.15s;
            box-sizing: border-box;
        }
        .m3-chip:active {
            background: var(--md-surface-tint-active) !important;
            color: var(--md-secondary) !important;
        }
        .m3-chip.is-active {
            background: var(--md-primary-container);
            border-color: var(--md-primary);
            color: var(--md-primary);
        }

        /* ── Хлебные крошки / навигация ── */
        nav.breadcrumb a, .breadcrumb a,
        .breadcrumb-holder a { color: var(--md-secondary) !important; text-decoration: none !important; }
        .breadcrumb-separator, .breadcrumb .separator { color: var(--md-on-surface-muted) !important; }

        /* ── Поиск / инпуты ── */
        .input-group,
        input[type="text"], input[type="search"], input[type="email"],
        input[type="number"], input[type="password"],
        textarea, select {
            background: var(--md-surface-tint) !important;
            border-color: rgba(255,255,255,0.12) !important;
            color: var(--md-on-surface-variant) !important;
        }

        /* ── Автодополнение поиска (хедер) ── */
        body .search-dropdown {
            background: var(--md-surface-container) !important;
            border: 1px solid rgba(255,255,255,0.12) !important;
            color: var(--md-on-surface-variant) !important;
            box-shadow: 0 8px 24px rgba(0,0,0,0.6) !important;
        }
        body .search-dropdown .list-title {
            color: var(--md-on-surface-variant) !important;
            font-size: calc(var(--m3-font-scale, 1) * 11px) !important;
        }
        body .search-dropdown ul a,
        body .search-dropdown .search-dropdown-list a {
            color: var(--md-on-surface-variant) !important;
            background: transparent !important;
        }
        body .search-dropdown ul a:active,
        body .search-dropdown .search-dropdown-list a:active {
            background: rgba(255,255,255,0.06) !important;
        }
        body .search-dropdown .link-txt {
            color: var(--md-secondary) !important;
        }
        body .search-dropdown .count-label {
            background: var(--md-primary-container) !important;
            color: var(--md-primary) !important;
            border-radius: 8px !important;
        }
        body .search-dropdown svg { fill: var(--md-on-surface-variant) !important; }
        /* Строки списка — убираем белый фон на hover/active */
        body .search-dropdown li,
        body .search-dropdown .search-dropdown-list li {
            background: transparent !important;
            color: var(--md-on-surface-variant) !important;
        }
        body .search-dropdown li:hover,
        body .search-dropdown .search-dropdown-list li:hover {
            background: rgba(255,255,255,0.06) !important;
        }
        /* Промо-блок в автодополнении поиска */
        .site-search-panel .site-search-section:has(.site-search-promo-item) { display: none !important; }

        /* ── Z-index: нативные оверлеи сайта поверх наших элементов ── */
        /* top-bar=100, bottom-nav=200, settings=300/301 — нативные должны быть выше всего */
        body .search-dropdown { z-index: 500 !important; }
        .vue-dropdown__menu { z-index: 500 !important; }
        /* .dropdown-menu намеренно НЕ переопределяем — Bootstrap 3 использует z-index
           как часть transition-анимации открытия; override на 500 схлопывает меню */

        /* ── Профильное выпадающее меню — тёмная стилизация ── */
        .dropdown-menu.profile-area,
        .js-top-bar-dropdown .dropdown-menu {
            background: var(--md-surface-container) !important;
            border: 1px solid rgba(255,255,255,0.12) !important;
            box-shadow: 0 8px 24px rgba(0,0,0,0.6) !important;
        }
        .dropdown-menu.profile-area li,
        .dropdown-menu.profile-area li a,
        .js-top-bar-dropdown .dropdown-menu li,
        .js-top-bar-dropdown .dropdown-menu li a {
            background: var(--md-surface-container) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .dropdown-menu.profile-area li a:hover,
        .dropdown-menu.profile-area li a:focus,
        .js-top-bar-dropdown .dropdown-menu li a:hover {
            background: rgba(255,255,255,0.08) !important;
            color: var(--md-on-surface) !important;
        }
        .dropdown-menu.profile-area li.premium-button,
        .dropdown-menu.profile-area li.premium-button a {
            background: rgba(208,188,255,0.08) !important;
            color: var(--md-primary) !important;
        }
        .dropdown-menu.profile-area .divider,
        .js-top-bar-dropdown .dropdown-menu .divider {
            background: rgba(255,255,255,0.12) !important;
            border: none !important;
        }
        /* ── Панель уведомлений ── */
        .notifications-dropdown-content {
            background: var(--md-surface-container) !important;
            border: 1px solid rgba(255,255,255,0.12) !important;
            box-shadow: 0 8px 24px rgba(0,0,0,0.6) !important;
        }
        .notifications-header {
            background: var(--md-surface-tint) !important;
            border-bottom: 1px solid rgba(255,255,255,0.08) !important;
            color: var(--md-on-surface) !important;
        }
        .notifications-header .font-bold { color: var(--md-on-surface) !important; }
        .notifications-header .action-btn {
            background: rgba(255,255,255,0.06) !important;
            color: var(--md-on-surface-variant) !important;
            border-radius: 8px !important;
        }
        .notifications-header .action-btn:hover {
            background: rgba(255,255,255,0.12) !important;
            color: var(--md-on-surface) !important;
        }
        #m3-notifications-slot .notifications-header .action-btn svg,
        #m3-notifications-slot .important-link svg {width:20px!important;height:20px!important;flex-shrink:0;}
        #m3-notifications-slot .notification svg.icon,
        #m3-notifications-slot .notification svg.svg-icon {width:22px!important;height:22px!important;min-width:22px!important;flex-shrink:0;}
        .notification {
            color: var(--md-on-surface-variant) !important;
            border-bottom: 1px solid rgba(255,255,255,0.06) !important;
        }
        .notification:hover { background: rgba(255,255,255,0.06) !important; }
        .notification svg.icon { color: var(--md-primary) !important; }
        .notification .font-bold { color: var(--md-on-surface) !important; }
        .notification .date { color: var(--md-on-surface-muted) !important; }
        .notification .word-break { color: var(--md-on-surface-variant) !important; }
        .img-circle { border-radius: 50% !important; }
        .notification .user-photo img,
        .notification .user-avatar img,
        .notification .avatar img,
        .notification .avatar-cropper img { border-radius: 50% !important; }
        .all-notification-link { border-top: 1px solid rgba(255,255,255,0.08) !important; }
        .all-notification-link a { color: var(--md-primary) !important; }
        .all-notification-link a:hover { color: var(--md-primary) !important; }
        .notifications-badge {
            background: var(--md-primary) !important;
            color: var(--md-surface-container) !important;
            border-radius: 9999px !important;
        }
        .badge { border-radius: 9999px !important; }

        /* Bootstrap модалки и их backdrop — выше settings sheet */
        .modal-backdrop { z-index: 400 !important; }
        .modal { z-index: 401 !important; }
        .dark-theme .modal .close { color: var(--md-on-surface-variant) !important; opacity: 0.7 !important; text-shadow: none !important; }
        /* Нативный <dialog> / Vue-оверлей .dialog-frame-root — явный z-index поверх наших fixed-элементов.
           Та же логика что в reader.js: без explicit z-index GeckoView top layer ненадёжен. */
        dialog, .dialog-frame-root { z-index: 6000 !important; }
        /* Убираем наши fixed UI пока диалог открыт. display:none (не visibility:hidden) —
           GeckoView требует полного удаления из paint tree чтобы диалог был виден. */
        body:has(dialog[open]) #m3-bottom-nav,
        body:has(dialog[open]) #m3-profile-scrim,
        body:has(dialog[open]) #m3-profile-sheet,
        body:has(dialog[open]) #m3-top-bar { display: none !important; }
        /* Bootstrap-модалы: убираем filter:brightness(.7) и задаём M3 фон */
        .dark-theme .modal-content { background-color: var(--md-surface-container-high) !important; filter: none !important; color: var(--md-on-surface-variant) !important; }
        .dark-theme .modal-header { border-bottom-color: rgba(255,255,255,0.1) !important; }
        .dark-theme .modal-footer { border-top-color: rgba(255,255,255,0.1) !important; }
        .dark-theme .modal-title { color: var(--md-on-surface) !important; }
        /* Инпуты внутри модалов — убираем filter, уже темнее через base-input */
        .dark-theme .modal input:not([type=button],[type=submit],[type=reset]),
        .dark-theme .modal select,
        .dark-theme .modal textarea { filter: none !important; background-color: var(--md-surface-container) !important; color: var(--md-on-surface-variant) !important; border-color: rgba(255,255,255,0.15) !important; }
        .dark-theme .modal .v-select:not(.common-select) { filter: none !important; }
        /* Кнопка закрытия модала (Bootstrap ×) — ficbook задаёт #000, на нашем тёмном фоне невидима */
        .dark-theme .modal .close { color: var(--md-on-surface-variant) !important; opacity: 0.7 !important; text-shadow: none !important; }
        .dark-theme .modal .close:hover { color: var(--md-on-surface) !important; opacity: 1 !important; }
        /* Bootstrap form-control — покрывает инпуты без явного type */
        .dark-theme .form-control { background-color: var(--md-surface-tint) !important; color: var(--md-on-surface-variant) !important; border-color: rgba(255,255,255,0.12) !important; }
        .dark-theme .form-control:focus { background-color: var(--md-surface-tint-high) !important; color: var(--md-on-surface) !important; border-color: var(--md-primary) !important; box-shadow: none !important; }
        .dark-theme .collection-button:not(:disabled):hover { background-color: var(--md-surface-tint-high) !important; color: var(--md-on-surface) !important; }
        /* Toastr / flash-уведомления */
        #toast-container, .toast-container,
        [id*="toastr"], [class*="toastr"] { z-index: 500 !important; }
        /* FancyBox / lightbox */
        .fancybox-overlay, .fancybox-wrap,
        [class*="fancybox"] { z-index: 500 !important; }

        /* ── Страница поиска (/search_fanfics и др.) ── */
        .search-field {
            background: var(--md-surface-tint) !important;
            border-color: rgba(255,255,255,0.12) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .search-field input, .search-field-input,
        input.search-field-input { color: var(--md-on-surface-variant) !important; }
        .search-field svg { fill: var(--md-on-surface-variant) !important; }

        /* ── Вкладки (ds-tab) ── */
        .ds-tab-item, a.ds-tab-item {
            background: transparent !important;
            color: var(--md-on-surface-variant) !important;
            border-bottom-color: transparent !important;
        }
        .ds-tab-item:hover, a.ds-tab-item:hover,
        .ds-tab-item:focus, a.ds-tab-item:focus {
            background: rgba(255,255,255,0.06) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .ds-tab-item.active, a.ds-tab-item.active {
            background: var(--md-primary-container) !important;
            color: var(--md-secondary) !important;
            border-bottom-color: var(--md-primary) !important;
        }

        /* ── Фильтры ── */
        .filter-group {
            background: var(--md-surface-container) !important;
            border-color: rgba(255,255,255,0.08) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .filter-group label, .filter-group .filter-label { color: var(--md-on-surface-muted) !important; }

        /* ── Кнопки (ds-btn) ── */
        a.ds-btn, button.ds-btn {
            background: var(--md-surface-tint) !important;
            color: var(--md-on-surface-variant) !important;
            border-color: rgba(255,255,255,0.12) !important;
            border-radius: 20px !important;
        }
        a.ds-btn:hover, button.ds-btn:hover,
        a.ds-btn:focus, button.ds-btn:focus {
            background: var(--md-surface-tint-high) !important;
            color: var(--md-on-surface) !important;
        }
        a.ds-btn.ds-btn-regular, button.ds-btn.ds-btn-regular {
            background: var(--md-surface-tint) !important;
            color: var(--md-on-surface-variant) !important;
            border-color: rgba(255,255,255,0.15) !important;
        }
        a.ds-btn.ds-btn-regular:hover, button.ds-btn.ds-btn-regular:hover,
        a.ds-btn.ds-btn-regular:focus, button.ds-btn.ds-btn-regular:focus {
            background: var(--md-surface-tint-high) !important;
            color: var(--md-on-surface) !important;
        }
        /* Активные состояния кнопок */
        a.ds-btn.ds-btn-success, button.ds-btn.ds-btn-success {
            background: #0D2B0D !important;
            color: #6FCF6F !important;
            border-color: #2D5A2D !important;
        }
        /* ds-btn-critic — активный дизлайк фандома */
        a.ds-btn.ds-btn-critic, button.ds-btn.ds-btn-critic {
            background: #2B0D0D !important;
            color: #EF6C6C !important;
            border-color: #5A2D2D !important;
        }
        /* ds-btn: loading / disabled */
        .ds-btn.loading { opacity: 0.6 !important; pointer-events: none !important; }
        .ds-btn.disabled, .ds-btn[disabled] { opacity: 0.4 !important; pointer-events: none !important; }
        /* Кнопки оценки отзывов */
        .btn-assessment { background: var(--md-surface-tint) !important; color: var(--md-on-surface-variant) !important; border-color: rgba(255,255,255,0.15) !important; border-radius: 20px !important; }
        .btn-assessment.active { color: #fff !important; border-color: transparent !important; }
        .btn-assessment.btn-good-assessment.active { background: #0D2B0D !important; }
        .btn-assessment.btn-neutral-assessment.active { background: #3A3A4A !important; }
        .btn-assessment.btn-bad-assessment.active { background: #2B0D0D !important; }
        /* follow-toggle */
        .follow-toggle { background: var(--md-surface-tint) !important; border-color: rgba(255,255,255,0.12) !important; }
        .follow-toggle-option { color: var(--md-on-surface-muted) !important; }
        .follow-toggle-option:has(input:checked) { color: var(--md-secondary) !important; }
        /* Кнопки-иконки (карусели и прочее) */
        button.ds-btn-icon, button.ds-btn.ds-btn-icon,
        button.ds-btn.ds-btn-mini.ds-btn-icon {
            background: var(--md-surface-tint) !important;
            color: var(--md-on-surface-variant) !important;
            border-color: rgba(255,255,255,0.12) !important;
            border-radius: 50% !important;
        }
        button.ds-btn-icon svg, button.ds-btn.ds-btn-icon svg { fill: var(--md-on-surface-variant) !important; }

        /* ── Пагинация ── */
        .pagination li a, .pagination li span,
        .ds-pagination a, .ds-pagination span,
        .pagination span.active, .ds-pagination span.active { background: var(--md-surface-tint) !important; color: var(--md-on-surface-variant) !important; border-color: rgba(255,255,255,0.12) !important; border-radius: 8px !important; }
        .pagination li.active a, .ds-pagination .active { background: var(--md-primary-container) !important; color: var(--md-secondary) !important; }

        /* ── Bottom Nav ── */
        #m3-bottom-nav {
            position: fixed; bottom: 0; left: 0; right: 0;
            height: calc(48px + env(safe-area-inset-bottom, 0px));
            padding-bottom: env(safe-area-inset-bottom, 0px);
            box-sizing: border-box;
            background-color: var(--md-surface-nav);
            display: flex; align-items: stretch;
            z-index: 200;
            border-top: 1px solid rgba(255,255,255,0.08);
        }
        #m3-bottom-nav a {
            flex: 1 1 0;min-width:0; display: flex; flex-direction: column;
            align-items: center; justify-content: center; gap: 2px;
            text-decoration: none; color: var(--md-on-surface-variant);
            font-size: calc(var(--m3-font-scale, 1) * 10px); font-family: system-ui, -apple-system, sans-serif;
            font-weight: 500; letter-spacing: 0.2px;
            padding: 2px 4px; position: relative;
            transition: color 0.15s;
            -webkit-tap-highlight-color: transparent;
            touch-action: manipulation; box-sizing: border-box;
            overflow: hidden;
        }
        #m3-bottom-nav a:is(:active,:hover,:focus) {background:transparent !important;box-shadow:none !important;}
        #m3-bottom-nav a[data-m3-icon-pressed] svg {color:var(--md-primary);}
        #m3-bottom-nav a.is-active[data-m3-icon-pressed] svg {color:var(--md-on-surface);}
        #m3-bottom-nav a.is-active { color: var(--md-primary); }
        #m3-bottom-nav svg { width: 20px; height: 20px; fill: currentColor; flex-shrink: 0; }
        .m3-nav-indicator { display: none; }
        #m3-bottom-nav .m3-nav-icon { display: flex; align-items: center; justify-content: center;flex:0 0 20px;height:20px; }
        #m3-bottom-nav .m3-nav-label {
            text-align:center;
            display:block;width:100%;flex:none;line-height:calc(var(--m3-font-scale,1)*12px);height:calc(var(--m3-font-scale,1)*12px);
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        /* ── Sheet shared ── */
        .m3-sheet-handle-row {
            width: 100%; height: 32px;
            display: flex; align-items: center; justify-content: center;
        }
        .m3-sheet-handle { width: 32px; height: 4px; background: var(--md-outline-variant); border-radius: 2px; }
        .m3-sheet-section-title {
            font-size: calc(var(--m3-font-scale, 1) * 11px); font-weight: 600; color: var(--md-on-surface-variant);
            text-transform: uppercase; letter-spacing: 0.8px;
            padding: 16px 20px 4px;
            font-family: system-ui, -apple-system, sans-serif;
        }
        .m3-nav-row {
            display: flex; align-items: center;
            padding: 14px 20px;
            border-top: 1px solid rgba(255,255,255,0.06);
            font-family: system-ui, -apple-system, sans-serif;
            text-decoration: none; color: var(--md-on-surface);
            -webkit-tap-highlight-color: transparent;
            touch-action: manipulation; cursor: pointer;
            user-select: none; -webkit-user-select: none;
            gap: 16px;
        }
        /* ── Switch — управляется JS-классом .on на враппере ── */
        .m3-nav-row-icon {
            width: 24px; height: 24px; flex-shrink: 0;
            display: flex; align-items: center; justify-content: center;
            color: var(--md-on-surface-variant);
        }
        .m3-nav-row-icon svg { width: 22px; height: 22px; fill: currentColor; }
        .m3-nav-row-text { flex: 1; font-size: calc(var(--m3-font-scale, 1) * 15px); font-weight: 500; }
        .m3-nav-row-arrow {
            width: 16px; height: 16px; flex-shrink: 0;
            display: flex; align-items: center; justify-content: center;
            opacity: 0.4;
        }
        .m3-nav-row-arrow svg { width: 16px; height: 16px; fill: var(--md-on-surface-variant); }

        .m3-toggle-label { font-size: calc(var(--m3-font-scale, 1) * 15px); font-weight: 500; color: var(--md-on-surface); }

        /* ── Switch — управляется JS-классом .on на враппере ── */
        .m3-sw {
            position: relative; width: 52px; height: 32px;
            flex-shrink: 0; pointer-events: none;
        }
        .m3-sw-track {
            position: absolute; inset: 0; border-radius: 16px;
            background: var(--md-outline-variant); border: 2px solid var(--md-on-surface-muted);
            transition: background 0.2s, border-color 0.2s;
            box-sizing: border-box;
        }
        .m3-sw.on .m3-sw-track { background: var(--md-primary-container); border-color: var(--md-primary-container); }
        .m3-sw-thumb {
            position: absolute;
            top: 50%; left: 4px;
            transform: translateY(-50%);
            width: 16px; height: 16px;
            border-radius: 50%; background: var(--md-on-surface-muted);
            transition: left 0.2s cubic-bezier(0.2,0,0,1),
                        width 0.2s cubic-bezier(0.2,0,0,1),
                        background 0.2s;
        }
        .m3-sw.on .m3-sw-thumb {
            left: 24px; width: 24px; background: #FFFFFF;
            border-radius: 12px;
        }

        /* ── Profile Sheet ── */
        #m3-profile-scrim {
            position: fixed; inset: 0;
            background: rgba(0,0,0,0.6);
            z-index: 300; opacity: 0; visibility: hidden;
            pointer-events: none;
            transition: opacity 0.24s, visibility 0.24s;
        }
        #m3-profile-scrim.open { opacity: 1; visibility: visible; pointer-events: auto; touch-action: none; }
        #m3-profile-sheet {
            position: fixed; left: 0; right: 0; bottom: 0;
            background: var(--md-surface-container); border-radius: 28px 28px 0 0;
            z-index: 301;
            padding: 0 0 max(24px, env(safe-area-inset-bottom, 0px));
            box-shadow: 0 -4px 24px rgba(0,0,0,0.6);
            transform: translateY(105%);
            transition: transform 0.28s cubic-bezier(0.2,0,0,1);
            max-height: 85vh; overflow-y: auto;
            pointer-events: none;
            touch-action: none;
        }
        #m3-profile-sheet.open { transform: translateY(0); pointer-events: auto; touch-action: pan-y; overscroll-behavior: contain; }

        /* Шапка профиля — аватар + никнейм */
        .m3-profile-header {
            display: flex; align-items: center; gap: 14px;
            padding: 20px 20px 16px;
            border-bottom: 1px solid rgba(255,255,255,0.08);
        }
        .m3-profile-avatar {
            width: 44px; height: 44px; border-radius: 50%; flex-shrink: 0;
            background: var(--md-primary-container); overflow: hidden;
            display: flex; align-items: center; justify-content: center;
        }
        .m3-profile-avatar img { width: 100%; height: 100%; object-fit: cover; }
        .m3-profile-avatar svg { width: 26px; height: 26px; fill: var(--md-on-surface-variant); }
        .m3-profile-name {
            font-size: calc(var(--m3-font-scale, 1) * 16px); font-weight: 600; color: var(--md-on-surface);
            font-family: system-ui, -apple-system, sans-serif;
        }
        .m3-profile-subname {
            font-size: calc(var(--m3-font-scale, 1) * 12px); color: var(--md-on-surface-variant); margin-top: 2px;
            font-family: system-ui, -apple-system, sans-serif;
        }

        /* Коллапсируемые секции */
        .m3-profile-section-btn {
            display: flex; align-items: center; width: 100%;
            padding: 12px 16px; gap: 14px; border: none;
            background: transparent; cursor: pointer; text-align: left;
            color: var(--md-on-surface-variant); font-size: calc(var(--m3-font-scale, 1) * 15px);
            font-family: system-ui, -apple-system, sans-serif;
        }
        .m3-profile-section-btn .m3-nav-row-icon svg { fill: var(--md-on-surface-variant); width: 20px; height: 20px; }
        .m3-profile-section-btn .m3-nav-row-text { flex: 1; color: var(--md-on-surface-variant); font-weight: 500; }
        .m3-section-chevron { flex-shrink: 0; display: flex; align-items: center; }
        .m3-section-chevron svg { width: 18px; height: 18px; fill: var(--md-on-surface-variant); transition: transform 0.2s; }
        .m3-profile-section-btn.expanded .m3-section-chevron svg { transform: rotate(180deg); }
        .m3-profile-section-btn.expanded { background: rgba(208,188,255,0.06); }
        .m3-profile-section-btn.expanded .m3-nav-row-text { color: var(--md-primary); }
        .m3-profile-section-btn.expanded .m3-nav-row-icon svg { fill: var(--md-primary); }

        /* Тело секции */
        .m3-profile-section-body {
            display: none; background: rgba(0,0,0,0.15);
        }
        .m3-profile-section-body.expanded { display: block; }
        .m3-profile-section-body .m3-nav-row { padding-left: 48px; }
        /* Скрываем иконки у обычных подпунктов, но НЕ у строк Вид-секции */
        .m3-profile-section-body .m3-nav-row-sub:not(.m3-view-toggle-row) .m3-nav-row-icon { display: none; }

        /* Вид-строки: текст слева, switch справа */
        .m3-view-toggle-row { padding-left: 16px !important; justify-content: space-between !important; }
        .m3-view-toggle-row .m3-nav-row-text { flex: 1; }

        /* Подпункты в секции — без иконки */
        .m3-nav-row-sub { }

        /* Разделитель перед футером */
        .m3-profile-divider {
            height: 1px; background: rgba(255,255,255,0.08);
            margin: 4px 0;
        }

        /* Logout-ряд — красный акцент */
        .m3-nav-row.m3-logout .m3-nav-row-text { color: #EF6C6C !important; }
        .m3-nav-row.m3-logout .m3-nav-row-icon svg { fill: #EF6C6C !important; }

        /* ════════════════════════════════════════════════════════
           Material 3 — стилизация главной страницы ficbook
           Только CSS, DOM не изменяется, функциональность не трогается
           ════════════════════════════════════════════════════════ */

        /* ── Карточки фанфиков ── */
        article.fanfic-inline {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            padding: 14px 16px 12px !important;
            margin: 0 0 8px !important;
            border: 1px solid rgba(255,255,255,0.08) !important;
            box-shadow: 0 1px 3px rgba(0,0,0,0.4) !important;
            color: var(--md-on-surface-variant) !important;
        }
        article.fanfic-inline::before {
            display: none !important;
            content: none !important;
        }
        article.fanfic-inline .with-before-line::before {
            display: none !important;
            content: none !important;
        }
        article.fanfic-inline.direction-het     { border-color: #2D5538 !important; }
        article.fanfic-inline.direction-slash   { border-color: #1A4A5E !important; }
        article.fanfic-inline.direction-gen     { border-color: #4A3520 !important; }
        article.fanfic-inline.direction-femslash{ border-color: #4E2038 !important; }
        article.fanfic-inline.direction-mixed   { border-color: #4A3800 !important; }
        article.fanfic-inline.direction-other   { border-color: #303050 !important; }
        article.fanfic-inline.direction-article { border-color: #404040 !important; }

        /* Заголовок фанфика */
        .fanfic-inline-title a,
        .fanfic-inline-title a.visit-link {
            color: var(--md-primary) !important;
            text-decoration: none !important;
            font-size: calc(var(--m3-font-scale, 1) * 15px) !important;
            font-weight: 600 !important;
            line-height: 1.35 !important;
        }
        /* Посещённые ссылки — приглушённый фиолетовый, как у ficbook base-6 но в нашей палитре */
        .fanfic-inline-title a:visited,
        .fanfic-inline-title a.visit-link:visited {
            color: var(--md-primary) !important;
        }

        /* Описание */
        .fanfic-description,
        .fanfic-description-text {
            color: var(--md-on-surface-variant) !important;
            font-size: calc(var(--m3-font-scale, 1) * 13px) !important;
            line-height: 1.5 !important;
            margin-top: 8px !important;
        }
        .fanfic-description {
            border-top-style: solid !important;
            border-top-width: 1px !important;
            border-image: linear-gradient(to right, transparent, rgba(255,255,255,0.12) 20%, rgba(255,255,255,0.12) 80%, transparent) 1 !important;
        }
        .fanfic-description-text {
            border-top: none !important;
        }

        /* Метаданные dl/dt/dd */
        dl.fanfic-inline-info {
            margin: 2px 0 !important;
            display: flex !important;
            flex-wrap: wrap !important;
            gap: 0 4px !important;
        }
        dl.fanfic-inline-info dt {
            color: var(--md-on-surface-muted) !important;
            font-size: calc(var(--m3-font-scale, 1) * 12px) !important;
            font-weight: 400 !important;
            margin: 0 !important;
        }
        dl.fanfic-inline-info dd {
            color: var(--md-on-surface-variant) !important;
            font-size: calc(var(--m3-font-scale, 1) * 12px) !important;
            margin: 0 !important;
        }
        dl.fanfic-inline-info dd a {
            color: var(--md-secondary) !important;
            text-decoration: none !important;
        }

        /* ── Чипы / бейджи (ds-label) ── */
        .ds-label {
            border-radius: 8px !important;
            padding: 3px 8px !important;
            font-size: calc(var(--m3-font-scale, 1) * 11px) !important;
            font-weight: 500 !important;
            line-height: 1.4 !important;
            border: 1px solid transparent !important;
            display: inline-flex !important;
            align-items: center !important;
            gap: 3px !important;
        }
        .ds-label svg { width: 12px !important; height: 12px !important; }

        /* Semantic badge colors are shared by Core with the reader and help pages. */

        /* ── Метки (теги) ── */
        a.tag {
            background: var(--md-surface-container) !important;
            color: var(--md-on-surface) !important;
            border: 1px solid rgba(255,255,255,0.12) !important;
            border-radius: 8px !important;
            padding: 5px 10px !important;
            font-size: calc(var(--m3-font-scale, 1) * 12.5px) !important;
            text-decoration: none !important;
            display: inline-block !important;
        }
        a.tag.hidden { display: none !important; }
        a.tag:active { background: var(--md-surface-tint-active) !important; }
        a.tag.tag-adult { background: rgba(255,80,80,0.06) !important; color: var(--md-error) !important; border-color: rgba(255,180,171,0.6) !important; }
        a.tag.tag-adult::after { display: none !important; }
        /* Теги-спойлеры — показываем с блюром вместо скрытой кнопки */
        a.tag.tag-spoiler { background: #1A2A1A !important; color: #80C080 !important; border-color: #2A4A2A !important; }
        a.tag.tag-spoiler::after { background: transparent !important; color: #80C080 !important; border-radius: 0 2px 2px 0 !important; }
        /* Переопределяем Bootstrap .hidden для спойлеров — показываем их сразу с блюром без ожидания JS */
        a.tag.tag-spoiler.hidden { display: inline-block !important; filter: blur(4px) !important; cursor: pointer !important; user-select: none !important; }
        a.tag.tag-spoiler.m3-spoiler-hidden { filter: blur(4px) !important; cursor: pointer !important; user-select: none !important; transition: filter 0.2s ease !important; }
        a.tag.tag-spoiler.m3-spoiler-hidden:active { filter: blur(0px) !important; }
        /* Кнопка "Спойлеры ..." — скрываем, т.к. показываем теги блюром */
        .show-hidden-tags-btn, .js-show-hidden-tags { display: none !important; }

        .tags { margin-top: 8px !important; line-height: 2 !important; }
        .tags .font-bold { color: var(--md-on-surface-muted) !important; font-size: calc(var(--m3-font-scale, 1) * 11px) !important; }

        /* ── Vue select (сортировка, выпадающие) ── */
        .v-select, .vs__dropdown-toggle,
        .vs__dropdown-menu {
            background: var(--md-surface-tint) !important;
            border-color: rgba(255,255,255,0.12) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .v-select * { background: inherit; }
        .vs__selected, .vs__search { color: var(--md-on-surface-variant) !important; background: transparent !important; }
        .vs__open-indicator svg { fill: var(--md-on-surface-variant) !important; }
        .vs__dropdown-option { color: var(--md-on-surface-variant) !important; background: var(--md-surface-tint) !important; }
        .vs__dropdown-option--highlight { background: var(--md-surface-tint-active) !important; color: var(--md-secondary) !important; }

        /* ── Меню «три точки» (fanfic-more-actions) ── */
        .fanfic-more-actions .fanfic-more-actions-btn,
        .fanfic-more-actions-btn {
            background: transparent !important;
            border-radius: 8px !important;
            color: var(--md-on-surface-variant) !important;
            user-select: none !important;
            -webkit-user-select: none !important;
            -webkit-touch-callout: none !important;
            visibility: hidden !important;
        }
        .fanfic-more-actions:not(.open) .fanfic-more-actions-btn { visibility: visible !important; }
        .fanfic-more-actions-btn svg,
        .fanfic-more-actions .fanfic-more-actions-btn svg { fill: var(--md-on-surface-variant) !important; }
        ul.fanfic-more-actions-body,
        .fanfic-more-actions .fanfic-more-actions-body,
        .fanfic-more-actions-body {
            background: var(--md-surface-container-high) !important;
            color: var(--md-on-surface-variant) !important;
            border-radius: 12px !important;
            border: 1px solid rgba(255,255,255,0.08) !important;
            box-shadow: 0 4px 20px rgba(0,0,0,0.5) !important;
        }
        .fanfic-more-actions-body li {
            color: var(--md-on-surface-variant) !important;
        }
        .fanfic-more-actions-body li svg { fill: var(--md-on-surface-variant) !important; }
        .fanfic-more-actions-body li:hover { background: rgba(255,255,255,0.06) !important; }
        .fanfic-more-actions-body li:active { background: rgba(255,255,255,0.10) !important; }
        /* Bootstrap text-success (#3c763d) — активный пункт: только цвет */
        .fanfic-more-actions-body li.text-success {
            color: #81C784 !important;
            background: transparent !important;
            font-weight: 600 !important;
            border-radius: 8px !important;
        }
        .fanfic-more-actions-body li.text-success svg { fill: #81C784 !important; }
        .fanfic-more-actions-body li.text-success:hover { background: rgba(255,255,255,0.06) !important; }
        .fanfic-more-actions-body li.text-success:active { background: rgba(255,255,255,0.10) !important; }

        /* ── Страница профиля ── */
        .profile-header {
            background-color: #141414 !important;
        }
        .profile-cover {
            background-color: #141414 !important;
        }
        /* Активный таб в боковой навигации профиля */
        .sidebar-nav-list li.active {
            background: var(--md-primary-container) !important;
            border-radius: 8px !important;
        }
        .sidebar-nav-list li.active a { color: var(--md-primary) !important; }
        /* Счётчик на табах профиля (Сборники 3, Блог 5 и т.д.) */
        .counter {
            background: var(--md-primary-container) !important;
            color: var(--md-primary) !important;
            border-radius: 8px !important;
        }
        /* Группа достижений */
        .achievement-group {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            border: none !important;
            box-shadow: 0 1px 3px rgba(0,0,0,0.4) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .achievement-group h3 { color: var(--md-on-surface) !important; }
        /* Отдельный элемент достижения */
        .achievement-item {
            background: #141414 !important;
            border-radius: 8px !important;
            opacity: 0.45 !important;
        }
        /* Полученное достижение — полная яркость + лёгкий тинт */
        .achievement-item.css-received {
            background: var(--md-primary-container) !important;
            border-radius: 8px !important;
            opacity: 1 !important;
        }

        /* ── Карточки конкурсов ── */
        .competition-list-item {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            border: none !important;
            margin-bottom: 8px !important;
            box-shadow: 0 1px 3px rgba(0,0,0,0.4) !important;
            color: var(--md-on-surface-variant) !important;
            overflow: hidden !important;
        }
        .competition-list-item a { color: var(--md-primary) !important; text-decoration: none !important; }
        .competition-list-item .text-muted { color: var(--md-on-surface-muted) !important; }

        /* ── Карточки бейджей ── */
        .user-badges-block {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            border: none !important;
            padding: 14px 16px !important;
            margin-bottom: 8px !important;
            box-shadow: 0 1px 3px rgba(0,0,0,0.4) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .user-badges-block a { color: var(--md-secondary) !important; text-decoration: none !important; }

        /* ── Карточки помощников (беты, гамма-ридеры и т.д.) ── */
        .assistant-card {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            border: none !important;
            box-shadow: 0 1px 3px rgba(0,0,0,0.4) !important;
            color: var(--md-on-surface-variant) !important;
            overflow: hidden !important;
        }
        .assistant-card-header {
            background: var(--md-surface-container-high) !important;
        }
        .assistant-card a { color: var(--md-secondary) !important; text-decoration: none !important; }
        .assistant-card .text-muted,
        .assistant-card .small { color: var(--md-on-surface-muted) !important; }
        .assistant-card .text-bold { color: var(--md-on-surface) !important; }
        /* Кнопка «Развернуть/Свернуть» описание */
        .assistant-card .opener {
            color: var(--md-secondary) !important;
            background: none !important;
            border: none !important;
        }

        /* ── Карточки сборников ── */
        .collection-card {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            padding: 14px 16px !important;
            margin-bottom: 8px !important;
            border: none !important;
            box-shadow: 0 1px 3px rgba(0,0,0,0.4) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .collection-card:active {
            background: var(--md-surface-container-high) !important;
        }
        .collection-card a {
            color: var(--md-primary) !important;
            text-decoration: none !important;
        }
        .collection-card .text-muted,
        .collection-card .small {
            color: var(--md-on-surface-muted) !important;
        }

        .read-notification {
            background: transparent !important;
        }

        /* ── Пэйринги/персонажи ── */
        a.pairing-link {
            color: var(--md-secondary) !important;
            text-decoration: none !important;
        }
        a.pairing-link.pairing-highlight {
            background: var(--md-primary-container) !important;
            border-radius: 4px !important;
            padding: 1px 4px !important;
            color: var(--md-secondary) !important;
        }

        /* ── Значок автора (user-badge) ── */
        .user-badge {
            border-radius: 4px !important;
        }
        /* Используем --user-badge-fg заданный сайтом — правильный контраст для любого фона */
        .user-badge-text {
            color: var(--user-badge-fg, var(--md-on-surface-variant)) !important;
            text-shadow: 0 1px 3px rgba(0,0,0,0.5) !important;
        }

        /* ── Заголовки секций ── */
        h2.heading {
            color: var(--md-on-surface) !important;
            font-size: calc(var(--m3-font-scale, 1) * 18px) !important;
            font-weight: 600 !important;
            letter-spacing: 0 !important;
            padding: 16px 0 10px !important;
            border-bottom: none !important;
        }

        /* ── Категории и все regular-box ── */
        .categories-container { margin-bottom: 8px !important; }
        .regular-box {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            border: none !important;
            padding: 14px 16px !important;
            margin-bottom: 8px !important;
            box-shadow: 0 1px 3px rgba(0,0,0,0.3) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .regular-box h3, .regular-box h2 {
            color: var(--md-on-surface) !important;
            font-size: calc(var(--m3-font-scale, 1) * 13px) !important;
            font-weight: 600 !important;
            margin: 0 0 10px !important;
            letter-spacing: 0.3px !important;
        }
        .regular-box a {
            color: var(--md-secondary) !important;
            text-decoration: none !important;
            font-size: calc(var(--m3-font-scale, 1) * 13px) !important;
        }
        .regular-box a:active { color: var(--md-primary) !important; }

        /* ── Карточки заявок ── */
        .request-card {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            border: none !important;
            padding: 14px 16px !important;
            margin-bottom: 8px !important;
            box-shadow: 0 1px 3px rgba(0,0,0,0.3) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .request-card-title,
        .request-card h3 a {
            color: var(--md-primary) !important;
            text-decoration: none !important;
            font-size: calc(var(--m3-font-scale, 1) * 14px) !important;
            font-weight: 600 !important;
        }
        .request-card .text-t1 { margin: 0 0 8px !important; }
        .request-card strong { color: var(--md-on-surface-muted) !important; font-weight: 500 !important; }
        .request-card .word-break { color: var(--md-on-surface-variant) !important; }
        .request-card span:not([class]) { color: var(--md-on-surface-variant) !important; }
        .request-card svg { fill: var(--md-on-surface-variant) !important; }
        .request-card .ds-hr { border-color: rgba(255,255,255,0.08) !important; }

        /* ── Кнопки "Ещё" (primary-box) ── */
        .primary-box.box-with-button {
            background: #141414 !important;
            border: none !important;
            padding: 4px 0 8px !important;
            text-align: center !important;
        }
        .primary-box.box-with-button .text-n1 {
            display: none !important;
        }
        a.ds-btn.ds-btn-primary, button.ds-btn.ds-btn-primary,
        a.ds-btn.ds-btn-mini.ds-btn-primary {
            background: var(--md-surface-container) !important;
            color: var(--md-secondary) !important;
            border: 1px solid var(--md-primary) !important;
            border-radius: 20px !important;
            padding: 8px 24px !important;
            font-size: calc(var(--m3-font-scale, 1) * 13px) !important;
            font-weight: 500 !important;
            text-decoration: none !important;
            display: inline-block !important;
        }
        a.ds-btn.ds-btn-primary:active,
        a.ds-btn.ds-btn-mini.ds-btn-primary:active {
            background: rgba(208,188,255,0.12) !important;
        }
        /* Активное состояние (Vue добавляет ds-btn-success-filled после нажатия) */
        button.ds-btn.ds-btn-success-filled,
        a.ds-btn.ds-btn-success-filled {
            background: #0D2B0D !important;
            color: #6FCF6F !important;
            border-color: #2D5A2D !important;
        }
        /* Кнопка "Подписаться на автора" (btn-default icon-button) */
        button.btn-default.icon-button, a.btn-default.icon-button {
            background: var(--md-surface-tint) !important;
            color: var(--md-on-surface-variant) !important;
            border-color: rgba(255,255,255,0.15) !important;
            border-radius: 50% !important;
        }

        /* ── Промо сетка обложек ── */
        section.home-promo h1 {
            color: var(--md-on-surface) !important;
            font-size: calc(var(--m3-font-scale, 1) * 20px) !important;
            font-weight: 600 !important;
            margin-bottom: 12px !important;
        }
        /* Карточки-ссылки промо-карусели — убираем сайтовые фоны направлений */
        a.fanfic-promo-item,
        a.js-promo-fanfic {
            background: var(--md-surface-container) !important;
        }
        .fanfic-promo-item {
            border-radius: 8px !important;
            overflow: hidden !important;
        }


        /* ── Промо-карусель toolbar ── */
        .fanfic-promo-carousel__toolbar { color: var(--md-on-surface) !important; }
        .fanfic-promo-carousel__toolbar .text-bold { color: var(--md-on-surface) !important; }
        button.ds-btn-icon.fanfic-promo-carousel__nav-btn,
        .fanfic-promo-carousel__toolbar .ds-btn-icon {
            background: var(--md-surface-tint) !important;
            border: 1px solid rgba(255,255,255,0.12) !important;
            color: var(--md-on-surface-variant) !important;
        }
        .fanfic-promo-carousel__toolbar .ds-btn-icon svg { fill: var(--md-on-surface-variant) !important; }
        /* Кнопки навигации карусели (класс на /buy-promo отличается от главной) */
        .fanfic-promo-carousel-button {
            background: var(--md-surface-tint) !important;
            color: var(--md-on-surface-variant) !important;
            border-color: rgba(255,255,255,0.12) !important;
        }
        .fanfic-promo-carousel-button svg { fill: var(--md-on-surface-variant) !important; }
        /* Фон самой секции карусели — убираем коричневый */
        section.fanfic-promo-carousel,
        section.js-fanfic-promo-carousel,
        section.home-promo {
            background: #141414 !important;
            color: var(--md-on-surface-variant) !important;
        }
        /* Карусели вне viewport — браузер пропускает layout/paint пока не видны.
           contain-intrinsic-size фиксирует высоту чтобы скролл не прыгал. */
        section.fanfic-promo-carousel,
        section.js-fanfic-promo-carousel {
            content-visibility: auto !important;
            contain-intrinsic-size: auto 333px !important;
        }
        /* content-box — общий контейнер ficbook, переменная не всегда применяется */
        .content-box {
            background: var(--md-surface-container) !important;
            color: var(--md-on-surface-variant) !important;
            border-color: rgba(255,255,255,0.08) !important;
        }
        /* Карточки внутри карусели */
        .fanfic-promo-carousel-card-container { color: var(--md-on-surface-variant) !important; }

        /* ── ТОП-страница: строка с рейтингом ── */
        .top-item-rating {
            background: var(--md-primary-container) !important;
            border-radius: 12px !important;
            border: none !important;
            color: var(--md-on-primary-container) !important;
        }
        .top-item-rating .font-bold { color: var(--md-primary) !important; }
        .top-item-rating .top-count-data { color: var(--md-on-surface-muted) !important; }
        .top-item-rating svg { fill: var(--md-on-surface-muted) !important; }

        /* ── Информационный блок-подсказка ── */
        .help-box {
            background: var(--md-surface-container) !important;
            border-radius: 12px !important;
            border: 1px solid rgba(255,255,255,0.08) !important;
            padding: 14px 16px !important;
            color: var(--md-on-surface-variant) !important;
        }
        .help-box strong { color: var(--md-on-surface) !important; }
        .help-box a { color: var(--md-secondary) !important; }

        /* ── Футерные кнопки ── */
        .btn-footer {
            background: var(--md-surface-container) !important;
            color: var(--md-on-surface-variant) !important;
            border-color: rgba(255,255,255,0.08) !important;
        }
        .btn-footer svg { fill: var(--md-on-surface-variant) !important; }

        /* ── Общие ссылки и текст ── */
        .main-holder a:not([class]),
        .main-holder a.word-break {
            color: var(--md-secondary) !important;
            text-decoration: none !important;
        }
        .main-holder .text-bold { color: var(--md-on-surface) !important; }

        /* ── Степпер масштаба текста ── */
        .m3-zoom-row {
            display: flex; align-items: center; justify-content: space-between;
            padding: 14px 20px;
            border-top: 1px solid rgba(255,255,255,0.06);
            font-family: system-ui, -apple-system, sans-serif;
            user-select: none; -webkit-user-select: none;
        }
        .m3-zoom-stepper {
            display: flex; align-items: center; gap: 4px; flex-shrink: 0;
        }
        .m3-zoom-btn {
            width: 36px; height: 36px; border-radius: 50%; border: none;
            background: rgba(202,196,208,0.12); color: var(--md-on-surface-variant);
            font-size: calc(var(--m3-font-scale, 1) * 20px); line-height: 1; cursor: pointer;
            display: flex; align-items: center; justify-content: center;
            -webkit-tap-highlight-color: transparent; touch-action: manipulation;
        }
        .m3-zoom-btn[data-m3-icon-pressed] {color:var(--md-primary);}
        .m3-zoom-val {
            min-width: 48px; text-align: center;
            font-size: calc(var(--m3-font-scale, 1) * 15px); font-weight: 500; color: var(--md-on-surface);
        }

            article[data-m3-compact] { position:relative; padding:12px !important; overflow:visible !important; }
            [data-m3-card="layout"] { display:grid !important; grid-template-columns:72px minmax(0,1fr); grid-template-rows:max-content max-content auto; align-items:start; gap:4px 12px; }
            [data-m3-card="flat"] { display:contents !important; }
            [data-m3-card="title"] { grid-column:2; grid-row:1; margin:0 !important; padding-right:30px; overflow-wrap:anywhere; }
            [data-m3-card="author"] { grid-column:2; grid-row:2; }
            [data-m3-card="badges"] { grid-column:2; grid-row:3; display:flex; flex-wrap:wrap; align-items:flex-start; align-content:flex-start; gap:3px; }
            [data-m3-card="fandom"] { grid-column:1 / -1; order:1; min-width:0; overflow-wrap:anywhere; }
            article[data-m3-compact] [data-m3-card="fandom"] { margin:4px 0 0 !important; }
            [data-m3-card="cover"] { grid-column:1; grid-row:1 / 4; width:72px !important; height:102px; align-self:start; border-radius:8px; overflow:hidden; }
            [data-m3-card="cover"] img { width:100% !important; height:100% !important; object-fit:cover; }
            [data-m3-card="cover"] picture { display:block; width:100% !important; height:100% !important; }
            .m3-cover-placeholder,.m3-resume-cover { display:flex; align-items:center; justify-content:center; background:var(--md-surface-container-high); color:var(--md-primary); font-size:30px; }
            .m3-cover-placeholder svg,.m3-resume-cover svg { width:32px; height:32px; fill:currentColor; flex:none; }
            [data-m3-request-card] { display:flex !important; flex-direction:column; gap:4px; padding:12px !important; border-radius:12px; background:var(--md-surface-container); overflow-wrap:anywhere; }
            [data-m3-card="pairings"],[data-m3-card="metadata"] { grid-column:1 / -1; order:2; min-width:0; overflow-wrap:anywhere; }
            [data-m3-request="fandom"] { order:1; margin-top:4px; }
            [data-m3-request="pairings"] { order:2; }
            [data-m3-card="pairings"] dd,[data-m3-request="pairings"] { font-size:calc(var(--m3-font-scale, 1) * 13px) !important; line-height:1.45; }
            [data-m3-card="pairings"] dd,[data-m3-card="metadata"] dd,[data-m3-card="fandom"] dd { min-width:0; max-width:100%; }
            article[data-m3-compact] [data-m3-card="tags"],[data-m3-request-card] [data-m3-request="tags"] { display:flex !important; flex-wrap:wrap; gap:4px 6px; grid-column:1 / -1; order:3; margin:4px 0 !important; min-width:0; max-width:100%; height:auto !important; max-height:none !important; overflow:visible !important; }
            [data-m3-card="tags"] a.tag,[data-m3-request="tags"] a.tag { display:inline-flex !important; align-items:center; max-width:100%; box-sizing:border-box; margin:0 !important; padding:4px 8px !important; line-height:1.4; white-space:normal !important; overflow-wrap:anywhere; }
            article[data-m3-compact] [data-m3-card="tags"] a.tag.hidden,[data-m3-request-card] [data-m3-request="tags"] a.tag.hidden { display:inline-flex !important; }
            [data-m3-card="pairings"] a,[data-m3-request="pairings"] a { white-space:normal !important; overflow-wrap:anywhere; }
            [data-m3-request="separator"] { order:4; margin:4px 0; }
            [data-m3-request="description"] { order:5; margin-top:4px; }
            [data-m3-request-expanded="false"] [data-m3-request="description"] { display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
            [data-m3-request-expanded="false"] [data-m3-request="detail"] { display:none !important; }
            [data-m3-request="detail"] { order:6; }
            [data-m3-request="toggle"] { display:block; order:7; align-self:flex-end; min-height:40px; margin:4px 0 0 auto; padding:6px 12px; color:var(--md-primary); background:transparent; border:0; border-radius:8px; cursor:pointer; }
            [data-m3-request="toggle"]:focus-visible { outline:2px solid var(--md-primary); }
            [data-m3-card="menu"] { position:absolute !important; top:8px; right:8px; }
            [data-m3-card="description"] { grid-column:1 / -1; order:4; margin:4px 0 0 !important; overflow-wrap:anywhere; }
            [data-m3-expanded="false"] [data-m3-card="description"] { display:-webkit-box !important; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
            [data-m3-card="detail"] { grid-column:1 / -1; order:5; }
            [data-m3-expanded="false"] [data-m3-card="detail"] { display:none !important; }
            [data-m3-card="toggle"] { grid-column:1 / -1; order:6; justify-self:end; min-height:40px; padding:6px 12px; background:transparent; color:var(--md-primary); border:0; border-radius:8px; cursor:pointer; }
            [data-m3-card="toggle"]:focus-visible { outline:2px solid var(--md-primary); }
            #m3-home-resume { padding:12px; min-width:0; max-width:100%; box-sizing:border-box; }
            .m3-home-heading { font-size:18px; margin:0 0 10px; color:var(--md-on-surface); }
            .m3-resume-rail,section.home-promo [data-m3-rail="true"],section.home-promo:not(.swiper, .swiper-container, .fanfic-promo-carousel) > .fanfic-promo-grid:not(.swiper, .swiper-container, .swiper-wrapper):has(> a.fanfic-promo-item) { display:flex !important; flex-wrap:nowrap !important; gap:12px !important; overflow-x:auto !important; scroll-snap-type:x proximity; padding-bottom:8px; max-width:100%; }
            .m3-resume-card { flex:0 0 min(310px,85vw); display:flex; align-items:flex-start; gap:12px; padding:12px; border-radius:12px; background:var(--md-surface-container); color:var(--md-on-surface); text-decoration:none; scroll-snap-align:start; box-sizing:border-box; }
            .m3-resume-cover { flex:0 0 56px; height:80px; border-radius:6px; overflow:hidden; }
            .m3-resume-cover img { width:100%; height:100%; object-fit:cover; }
            .m3-resume-text { flex:1; align-self:stretch; display:flex; flex-direction:column; justify-content:flex-start; gap:6px; min-width:0; overflow-wrap:anywhere; }
            .m3-resume-text > strong,.m3-resume-text > span { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; line-height:1.4; max-height:2.8em; overflow:hidden; flex-shrink:0; }
            .m3-resume-text small { margin-top:auto; white-space:nowrap; flex-shrink:0; color:var(--md-primary); }
            /* Only resize the native cards. Their cover, gradient, labels and text
               keep the site's positioning and stacking instead of a second layout. */
            section.home-promo [data-m3-rail="true"],section.home-promo:not(.swiper, .swiper-container, .fanfic-promo-carousel) > .fanfic-promo-grid:not(.swiper, .swiper-container, .swiper-wrapper):has(> a.fanfic-promo-item) { align-items:flex-start; }
            section.home-promo [data-m3-rail="true"] > a,section.home-promo:not(.swiper, .swiper-container, .fanfic-promo-carousel) > .fanfic-promo-grid:not(.swiper, .swiper-container, .swiper-wrapper) > a.fanfic-promo-item { flex:0 0 132px !important; width:132px !important; min-width:0 !important; scroll-snap-align:start; }
            section.home-promo [data-m3-rail="true"] > a > .ds-label,section.home-promo:not(.swiper, .swiper-container, .fanfic-promo-carousel) > .fanfic-promo-grid:not(.swiper, .swiper-container, .swiper-wrapper) > a.fanfic-promo-item > .ds-label { padding:3px !important; }

    `;
    style.textContent += '.m3-zoom-row{flex-wrap:wrap;gap:12px}.m3-zoom-btn{width:max(36px,24px * var(--m3-font-scale,1));height:max(36px,24px * var(--m3-font-scale,1));flex-shrink:0}.m3-toggle-label,.m3-nav-row-text{min-width:0;overflow-wrap:anywhere}#m3-bottom-nav{height:calc(max(48px,26px + 14px * var(--m3-font-scale,1)) + env(safe-area-inset-bottom,0px))}body{padding-bottom:calc(max(48px,26px + 14px * var(--m3-font-scale,1)) + env(safe-area-inset-bottom,0px))!important}.site-search-input-row{height:auto!important}';
    style.textContent += '.m3-resume-header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;margin-bottom:10px}.m3-resume-header .m3-home-heading{margin:0}.m3-resume-control{font:500 14px/1.4 system-ui,sans-serif;min-height:44px;padding:8px 12px;border:0;border-radius:12px;color:var(--md-primary);background:transparent;cursor:pointer}.m3-resume-entry{position:relative;display:flex;flex:0 0 min(310px,85vw);min-width:0}.m3-resume-entry .m3-resume-card{flex:1;min-width:0;box-sizing:border-box}.m3-resume-text>strong{margin-right:32px;padding-right:0}.m3-resume-text small{white-space:normal;line-height:1.4}.m3-resume-dismiss{position:absolute;right:0;top:0;width:44px;height:44px;display:flex;align-items:center;justify-content:center;border:0;border-radius:50%;padding:0;background:transparent;color:var(--md-on-surface-variant);cursor:pointer;-webkit-tap-highlight-color:transparent}.m3-resume-dismiss svg{width:20px;height:20px;fill:currentColor}.m3-resume-dismiss[data-m3-icon-pressed]{color:var(--md-primary)}.m3-resume-control:focus-visible,.m3-resume-dismiss:focus-visible{outline:2px solid var(--md-primary);outline-offset:-2px}.m3-resume-feedback{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px;color:var(--md-on-surface-variant)}#m3-home-resume [hidden]{display:none!important}';
    (document.head || document.documentElement).appendChild(style);

    // Применяем сохранённый масштаб текста
    document.documentElement.style.setProperty('--m3-font-scale', String(globalThis.FicbookCore.getUiScale()));

    // Keep the opaque dark document canvas while its app navigation mounts.
    const antiFoucStyle = document.createElement('style');
    antiFoucStyle.id = 'm3-home-anti-fouc';
    antiFoucStyle.textContent = 'html{background:#141414!important;color-scheme:only dark!important}body{visibility:hidden!important}#m3-top-bar,#m3-bottom-nav{visibility:visible!important}';
    (document.head || document.documentElement).appendChild(antiFoucStyle);

    let antiFoucRemoved = false, revealScheduled = false;
    function finishReveal() {
        ensureHomeStyle(); antiFoucRemoved = true; antiFoucStyle.remove();
    }
    function revealPage() {
        if (antiFoucRemoved || revealScheduled) return;
        revealScheduled = true;
        const finish = () => {
            if (antiFoucRemoved) return;
            finishReveal(); clearTimeout(deadline);
        };
        const deadline = setTimeout(finish,250);
        requestAnimationFrame(() => requestAnimationFrame(finish));
    }
    // Never expose partially parsed HTML because an arbitrary short timer expired.
    // If initialization fails, keep the native page available after parsing finishes.
    setTimeout(() => {
        if (document.readyState !== 'loading') revealPage();
        else document.addEventListener('DOMContentLoaded',revealPage,{once:true});
    },5000);

    // Следим за появлением Vue-компонентов — когда они монтируют <style>,
    // переставляем наш style в самый конец head чтобы наш CSS побеждал в каскаде.
    // Проверка позиции останавливает повторные перемещения после нашего же изменения.
    function ensureHomeStyle() {
        const parent = document.head || document.documentElement;
        if (!antiFoucRemoved && antiFoucStyle.parentNode !== parent) parent.appendChild(antiFoucStyle);
        if (style.parentNode !== parent || style !== parent.lastElementChild) parent.appendChild(style);
        if (style.sheet) style.sheet.disabled=false;
        // A replaced head must remain observed too; the root observer detects that replacement.
        styleReorderObserver.observe(parent, { childList: true });
    }
    const styleReorderObserver = new MutationObserver(() => {
        ensureHomeStyle();
    });
    styleReorderObserver.observe(document.documentElement, { childList: true });
    styleReorderObserver.observe(document.head || document.documentElement, { childList: true });

    // ─── Блоки главной ───────────────────────────────────────────────────────────
    const BLOCKS = [
        {
            key:   'promo',
            label: 'Промо-подборка',
            sub:   'Блок «Книга фанфиков» с обложками',
            find:  () => document.querySelectorAll('section.home-promo'),
        },
        {
            key:   'categories',
            label: 'Категории',
            sub:   'Жанры и фэндомы',
            find:  () => document.querySelectorAll('div.categories-container'),
        },
        {
            key:   'hotWorks',
            label: 'Горячие работы',
            sub:   'Список популярных фанфиков',
            find:  () => {
                const result = [];
                document.querySelectorAll('main section').forEach(s => {
                    if (!s.querySelector(':scope > h2.heading')) return;
                    if (s.querySelector(':scope > div.request-card')) return;
                    if (s.classList.contains('fanfic-promo-carousel')) return;
                    result.push(s);
                });
                return result;
            },
        },
        {
            key:   'hotRequests',
            label: 'Горячие заявки',
            sub:   'Список читательских заявок',
            find:  () => {
                const result = [];
                document.querySelectorAll('main section').forEach(s => {
                    if (!s.querySelector(':scope > h2.heading')) return;
                    if (!s.querySelector(':scope > div.request-card')) return;
                    result.push(s);
                });
                return result;
            },
        },
        {
            key:   'promoCarousels',
            label: 'Промо-карусели',
            sub:   'Рекламные карусели ficbook',
            find:  () => document.querySelectorAll('section.fanfic-promo-carousel, section.js-fanfic-promo-carousel'),
        },
        {
            key:   'footer',
            label: 'Футер',
            sub:   'Нижний колонтитул сайта',
            find:  () => document.querySelectorAll('footer'),
        },
    ];

    function applyBlock(block) {
        const hide = isHidden(SETTINGS_KEYS[block.key]);
        block.find().forEach(el => {
            if (hide) {
                el.style.setProperty('display', 'none', 'important');
            } else {
                el.style.removeProperty('display');
            }
        });
    }

    function applyAllBlocks() { BLOCKS.forEach(applyBlock); }

    // ─── Реклама (всегда удаляется, не настраивается) ────────────────────────────
    const INSTALL_DIALOG_ROOTS = 'dialog,[role="dialog"]';
    const ANDROID_APP_LINK = 'a[href*="play.google.com/"][href*="id=com.breakpoint.ficbook"]';
    const IOS_APP_LINK = 'a[href*="apps.apple.com/"][href*="id6739503607"]';
    const INSTALL_BANNER_SEL = '.android-smart-banner,.ios-smart-banner,' +
        '[class*="smart-banner"]:has(' + ANDROID_APP_LINK + '),' +
        '[class*="smart-banner"]:has(' + IOS_APP_LINK + ')';
    const INSTALL_STORE_LINKS = 'a[href*="play.google.com/"],a[href*="apps.apple.com/"],a[href="/app-download"],a[href^="/app-download?"]';
    const INSTALL_DIALOG_SEL = ['dialog','[role="dialog"]'].map(root => root + ':has(' + ANDROID_APP_LINK + '):has(' + IOS_APP_LINK + ')').join(',');
    function isInstallDialog(node) {
        if (!node.matches(INSTALL_DIALOG_ROOTS)) return false;
        if (node.querySelector(ANDROID_APP_LINK) && node.querySelector(IOS_APP_LINK)) return true;
        const heading = [...node.querySelectorAll('header,h1,h2,h3,[role="heading"]')].map(el=>el.textContent.replace(/\s+/g,' ').trim()).join(' ');
        return Boolean(node.querySelector(INSTALL_STORE_LINKS)) && /(?:установ|скача|попроб|мобильн).{0,70}приложен.{0,30}фикбук/i.test(heading);
    }
    function removeAdNode(node) {
        if (!node.isConnected) return;
        if (isInstallDialog(node)) {
            // Let the site's close handler reset its modal state. Native close also
            // releases the HTML dialog top layer if Vue has not mounted yet.
            try { node.querySelector('button.dialog-close,button[aria-label="Закрыть" i],button[aria-label="Close" i]')?.click(); } catch (_) {}
            try { if (node.open && typeof node.close==='function') node.close(); } catch (_) {}
        }
        node.remove();
    }
    const AD_RULES = [
        {
            selectors: [
                '.js-fb-ad-slot', '.fb-ad-slot',
                '[class*="tds-sticky_container"]',
                '#sticky_container_BOTTOM', '[id*="ad_container"]',
                '.global-banner-2', 'app-install-ads', INSTALL_BANNER_SEL, INSTALL_DIALOG_SEL,
            ],
        },
        {
            selectors: ['.page-footer-apps'],
            contentCheck: el => !el.closest(INSTALL_DIALOG_ROOTS) && !!el.querySelector(
                'a[href*="play.google.com"], a[href*="apps.apple.com"], a[href*="app-store"], a[href*="google-play"]'
            ),
        },
    ];

    function removeAds() {
        document.querySelectorAll(INSTALL_DIALOG_ROOTS).forEach(node=>{if(isInstallDialog(node))removeAdNode(node);});
        AD_RULES.forEach(rule => {
            rule.selectors.forEach(sel => {
                try { document.querySelectorAll(sel).forEach(removeAdNode); } catch (_) {}
            });
            if (rule.contentCheck) {
                document.querySelectorAll('section').forEach(el => {
                    if (rule.contentCheck(el)) el.remove();
                });
            }
        });
        document.querySelectorAll('noscript').forEach(el => el.remove());
        document.querySelector('meta[name="apple-itunes-app"]')?.remove();
    }

    const ALL_AD_SEL = AD_RULES.flatMap(r => r.selectors).join(',');
    // Known ad containers stay hidden even before Vue's mutation is processed.
    style.textContent += ALL_AD_SEL + '{display:none!important}';
    style.textContent += INSTALL_DIALOG_SEL + '{visibility:hidden!important;pointer-events:none!important}' +
        'dialog:has(' + ANDROID_APP_LINK + '):has(' + IOS_APP_LINK + ')::backdrop{background:transparent!important;pointer-events:none!important}';

    function matchesAd(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
        if (isInstallDialog(el)) return true;
        for (const rule of AD_RULES) {
            for (const sel of rule.selectors) {
                try { if (el.matches(sel)) return true; } catch (_) {}
            }
            if (rule.contentCheck && el.matches('section') && rule.contentCheck(el)) return true;
        }
        return false;
    }

    const DIRECTION_CLASSES = ['direction-het','direction-slash','direction-gen','direction-femslash','direction-mixed','direction-other','direction-article'];

    function applyDirectionToCard(article) {
        if (!article.matches('article.fanfic-inline')) return;
        const label = article.querySelector('.ds-label[class*="direction-"]');
        if (!label) return;
        const dir = DIRECTION_CLASSES.find(c => label.classList.contains(c));
        if (dir && !article.classList.contains(dir)) {
            DIRECTION_CLASSES.forEach(c => article.classList.remove(c));
            article.classList.add(dir);
        }
    }

    // Универсальная оптимизация изображений и скроллируемых контейнеров.
    // Ficbook не использует decoding="async" — синхронное декодирование блокирует
    // main thread при скролле. loading="lazy" не ставим из JS — браузер к DOMContentLoaded
    // уже запустил preload scanner, атрибут опоздает. Только decoding="async".
    function optimizeImages(root) {
        const imgs = (root.matches && root.matches('img'))
            ? [root]
            : [...(root.querySelectorAll ? root.querySelectorAll('img') : [])];
        imgs.forEach(img => {
            if (img.dataset.m3Optimized) return;
            img.dataset.m3Optimized = '1';
            if (!img.getAttribute('decoding')) img.setAttribute('decoding', 'async');
        });
    }

    // will-change: transform на горизонтально-скроллируемые контейнеры —
    // создаёт GPU-слой, свайп обрабатывается на compositor thread без main thread.
    // Сужаем выборку до реальных кандидатов чтобы не делать getComputedStyle на всём DOM.
    const SCROLL_CONTAINER_SELECTORS = [
        '.fanfic-promo-carousel-card-container',
        '.fanfic-promo-carousel',
        '[class*="carousel"]',
        '[class*="slider"]',
        '[class*="scroll"]',
    ].join(',');

    function optimizeScrollContainers(root) {
        const els = root.querySelectorAll ? root.querySelectorAll(SCROLL_CONTAINER_SELECTORS) : [];
        [...els].forEach(el => {
            if (el.dataset.m3ScrollOpt) return;
            el.dataset.m3ScrollOpt = '1';
            // Scroll containers are composited by the engine; do not retain a GPU layer for every candidate.
        });
    }

    function optimizeAllImages() {
        optimizeImages(document.body);
        optimizeScrollContainers(document.body);
    }

    const boundSpoilers = new WeakSet();
    function applySpoilerTags(root) {
        // Ficbook скрывает спойлер-теги через Bootstrap .hidden.
        // Мы убираем hidden, показываем тег с блюром, клик снимает блюр.
        const tags = (root.matches && root.matches('a.tag.tag-spoiler'))
            ? [root]
            : [...(root.querySelectorAll ? root.querySelectorAll('a.tag.tag-spoiler') : [])];
        tags.forEach(tag => {
            if (tag.classList.contains('hidden')) {
                tag.classList.remove('hidden'); tag.classList.add('m3-spoiler-hidden');
            }
            if (boundSpoilers.has(tag)) return;
            boundSpoilers.add(tag);
            if (!tag.dataset.m3Spoiler) {
                tag.classList.remove('hidden');
                tag.classList.add('m3-spoiler-hidden');
            }
            tag.dataset.m3Spoiler = '1';
            tag.addEventListener('click', e => {
                if (tag.classList.contains('m3-spoiler-hidden')) {
                    e.preventDefault();
                    tag.classList.remove('m3-spoiler-hidden');
                }
            });
        });
    }

    function tagCardsWithDirection() {
        document.querySelectorAll('article.fanfic-inline').forEach(applyDirectionToCard);
    }

    function applyAllSpoilerTags() {
        applySpoilerTags(document.body);
    }

    const adObserver = new MutationObserver(mutations => {
        for (const { addedNodes, type, target } of mutations) {
            const owner = (target.nodeType===Node.ELEMENT_NODE ? target : target.parentElement)?.closest(INSTALL_DIALOG_ROOTS + ',' + INSTALL_BANNER_SEL);
            if (owner && matchesAd(owner)) { removeAdNode(owner); continue; }
            if (type==='attributes' && matchesAd(target)) { removeAdNode(target); continue; }
            for (const node of addedNodes) {
                if (node.nodeType !== Node.ELEMENT_NODE) continue;
                if (node.id === 'm3-top-bar' || node.id === 'm3-bottom-nav' || node.id === 'm3-profile-scrim' || node.id === 'm3-profile-sheet') continue;
                applyDirectionToCard(node);
                try { node.querySelectorAll('article.fanfic-inline').forEach(applyDirectionToCard); } catch (_) {}
                applySpoilerTags(node);
                optimizeImages(node);
                optimizeScrollContainers(node);
                if (matchesAd(node)) {
                    removeAdNode(node);
                } else {
                    node.querySelectorAll(INSTALL_DIALOG_ROOTS).forEach(el=>{if(isInstallDialog(el))removeAdNode(el);});
                    try { node.querySelectorAll(ALL_AD_SEL).forEach(removeAdNode); } catch (_) {}
                    AD_RULES.forEach(rule => {
                        if (!rule.contentCheck) return;
                        node.querySelectorAll('section').forEach(el => {
                            if (rule.contentCheck(el)) el.remove();
                        });
                    });
                }
            }
        }
    });
    function observeAds() {
        if (document.body) adObserver.observe(document.body, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['class','id','open','href','src']});
    }

    // ─── Sheet: swipe-to-dismiss ─────────────────────────────────────────────────
    function bindSwipeToDismiss(sheetNode, closeFn) {
        let startY = 0, deltaY = 0, isDragging = false;
        const bar = sheetNode.querySelector('.m3-sheet-handle-row') || sheetNode;

        bar.addEventListener('touchstart', e => {
            if (e.touches.length !== 1) return;
            startY = e.touches[0].clientY;
            deltaY = 0;
            isDragging = true;
            sheetNode.style.transition = 'none';
        }, { passive: true });

        bar.addEventListener('touchmove', e => {
            if (!isDragging || e.touches.length !== 1) return;
            const diff = e.touches[0].clientY - startY;
            if (diff > 0) { deltaY = diff; sheetNode.style.transform = `translateY(${diff}px)`; }
        }, { passive: true });

        const onEnd = () => {
            if (!isDragging) return;
            isDragging = false;
            sheetNode.style.transition = '';
            sheetNode.style.transform = '';
            if (deltaY > 80) {
                closeFn();
            } else if (deltaY > 10) {
                bar.dataset.swiped = '1';
                setTimeout(() => { delete bar.dataset.swiped; }, 300);
            }
        };
        bar.addEventListener('touchend', onEnd);
        bar.addEventListener('touchcancel', onEnd);
    }

    // ─── Масштаб текста (общий модуль) ──────────────────────────────────────────
    const ZOOM_MIN     = 0.5;
    const ZOOM_MAX     = 2.0;
    const ZOOM_STEP    = 0.05;

    function readZoom() { return globalThis.FicbookCore.getUiScale(); }
    function fmtZoom(v) { return Math.round(v * 100) + '%'; }
    function applyZoom(v, valEl) {
        const value = globalThis.FicbookCore.setUiScale(v);
        if (valEl) valEl.textContent = fmtZoom(value);
    }

    function buildZoomStepper() {
        const zoomRow = document.createElement('div');
        zoomRow.className = 'm3-zoom-row';

        const zoomLabel = document.createElement('div');
        zoomLabel.className = 'm3-toggle-label';
        zoomLabel.textContent = 'Масштаб текста';

        const zoomStepper = document.createElement('div');
        zoomStepper.className = 'm3-zoom-stepper';

        const zoomMinus = document.createElement('button');
        zoomMinus.className = 'm3-zoom-btn';
        zoomMinus.textContent = '−';
        zoomMinus.setAttribute('aria-label', 'Уменьшить');

        const zoomValEl = document.createElement('span');
        zoomValEl.className = 'm3-zoom-val';
        zoomValEl.textContent = fmtZoom(readZoom());

        const zoomPlus = document.createElement('button');
        zoomPlus.className = 'm3-zoom-btn';
        zoomPlus.textContent = '+';
        zoomPlus.setAttribute('aria-label', 'Увеличить');

        zoomStepper.append(zoomMinus, zoomValEl, zoomPlus);
        zoomRow.append(zoomLabel, zoomStepper);

        zoomMinus.addEventListener('click', (e) => {
            e.stopPropagation();
            const cur = readZoom();
            const next = Math.max(ZOOM_MIN, Math.round((cur - ZOOM_STEP) * 100) / 100);
            if (next !== cur) applyZoom(next, zoomValEl);
        });
        zoomPlus.addEventListener('click', (e) => {
            e.stopPropagation();
            const cur = readZoom();
            const next = Math.min(ZOOM_MAX, Math.round((cur + ZOOM_STEP) * 100) / 100);
            if (next !== cur) applyZoom(next, zoomValEl);
        });

        return zoomRow;
    }

    if (!window._ficbookSheetPopstate) {
        window._ficbookSheetPopstate = true;
        window.addEventListener('popstate', e => {
            const pscrim = document.getElementById('m3-profile-scrim');
            if (pscrim && pscrim.classList.contains('open') && e.state?.ficbookProfileSheet !== true) {
                closeProfileSheet(true);
            }
        });
    }

    // ─── Profile Sheet ───────────────────────────────────────────────────────────
    const SVG_LOGOUT    = `<svg viewBox="0 0 24 24"><path d="M10.09 15.59L11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67l-2.58 2.59zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/></svg>`;
    // Inline site glyphs preserve their visual size without fetching the remote sprite.
    const SVG_SEARCH = `<svg viewBox="0 0 16 16"><path d="M6.3 0C2.8 0 0 2.8 0 6.3s2.8 6.4 6.3 6.4 6.4-2.8 6.4-6.4C12.7 2.8 9.9 0 6.3 0zm0 11.4c-2.8 0-5-2.3-5-5.1s2.3-5 5-5c2.8 0 5.1 2.3 5.1 5 0 2.8-2.3 5.1-5.1 5.1zM15.8 14.9 12.9 12c-.3-.3-.7-.3-.9 0s-.3.7 0 .9l2.9 2.9c.3.3.7.3.9 0s.3-.7 0-.9z"/></svg>`;
    const SVG_SETTINGS  = `<svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>`;
    const SVG_STAR      = `<svg viewBox="0 0 24 24"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`;
    const SVG_BELL      = `<svg viewBox="0 0 24 24"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>`;
    const SVG_PEN       = `<svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>`;
    const SVG_BOOKMARK  = `<svg viewBox="0 0 24 24"><path d="M17 3H7c-1.1 0-1.99.9-1.99 2L5 21l7-3 7 3V5c0-1.1-.9-2-2-2z"/></svg>`;
    const SVG_GIFT      = `<svg viewBox="0 0 24 24"><path d="M20 6h-2.18c.07-.31.18-.62.18-.98C18 3.36 16.64 2 14.98 2c-.96 0-1.77.49-2.38 1.19L12 3.85l-.59-.66C10.79 2.49 9.98 2 9.02 2 7.36 2 6 3.36 6 5.02c0 .36.1.67.18.98H4c-1.1 0-2 .9-2 2v3c0 1.1.9 2 2 2h.5v6c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2v-6H20c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-5.02-2c.55 0 1.02.47 1.02 1.02S15.53 6.04 14.98 6H13c0-1.09.89-2 1.98-2zM9.02 4C10.11 4 11 4.91 11 6H9.02C8.47 6 8 5.53 8 4.98S8.47 4 9.02 4zM4 8h16v3H4V8zm2.5 11v-6h11v6h-11z"/></svg>`;

    // SVG-иконки для профильного меню
    const SVG_NEWS      = `<svg viewBox="0 0 24 24"><path d="M20 3H4v10c0 2.21 1.79 4 4 4h6c2.21 0 4-1.79 4-4v-3h2c1.11 0 2-.89 2-2V5c0-1.11-.89-2-2-2zm0 5h-2V5h2v3zM4 19h16v2H4z"/></svg>`;
    const SVG_MSG       = `<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>`;
    const SVG_BADGE     = `<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/></svg>`;
    const SVG_BLOG      = `<svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM21.41 6.34l-3.75-3.75-2.66 2.65 3.75 3.75z"/></svg>`;
    const SVG_REVIEWS   = `<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v14l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-7 9h-2V5h2v6zm0 4h-2v-2h2v2z"/></svg>`;
    const SVG_COLL      = `<svg viewBox="0 0 24 24"><path d="M22 16V4c0-1.1-.9-2-2-2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2zm-11-4l2.03 2.71L16 11l4 5H8l3-4zM2 6v14c0 1.1.9 2 2 2h14v-2H4V6H2z"/></svg>`;
    const SVG_DISCUSS   = `<svg viewBox="0 0 24 24"><path d="M21 15c0 1.1-.9 2-2 2H7l-4 4V5c0-1.1.9-2 2-2h14c1.1 0 2 .9 2 2v10z"/></svg>`;
    const SVG_SUBS      = `<svg viewBox="0 0 24 24"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg>`;
    const SVG_LIKED     = `<svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
    const SVG_READED    = `<svg viewBox="0 0 24 24"><path d="M21 5c-1.11-.35-2.33-.5-3.5-.5-1.95 0-4.05.4-5.5 1.5-1.45-1.1-3.55-1.5-5.5-1.5S2.45 4.9 1 6v14.65c0 .25.25.5.5.5.1 0 .15-.05.25-.05C3.1 20.45 5.05 20 6.5 20c1.95 0 4.05.4 5.5 1.5 1.35-.85 3.8-1.5 5.5-1.5 1.65 0 3.35.3 4.75 1.05.1.05.15.05.25.05.25 0 .5-.25.5-.5V6c-.6-.45-1.25-.75-2-1zm0 13.5c-1.1-.35-2.3-.5-3.5-.5-1.7 0-4.15.65-5.5 1.5V8c1.35-.85 3.8-1.5 5.5-1.5 1.2 0 2.4.15 3.5.5v11.5z"/></svg>`;
    const SVG_HISTORY   = `<svg viewBox="0 0 24 24"><path d="M13 3c-4.97 0-9 4.03-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.03 9-9s-4.03-9-9-9zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/></svg>`;
    const SVG_VISITED   = `<svg viewBox="0 0 24 24"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>`;
    const SVG_FEEDS     = `<svg viewBox="0 0 24 24"><path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/></svg>`;
    const SVG_REQUEST   = `<svg viewBox="0 0 24 24"><path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm-1 7V3.5L18.5 9H13zm-2 9l-4-4 1.4-1.4 2.6 2.6 5.6-5.6L17 11l-7 7z"/></svg>`;
    const SVG_SUPPORT   = `<svg viewBox="0 0 24 24"><path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>`;
    const SVG_SYSMSGS   = `<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>`;
    const SVG_SITENEWS  = `<svg viewBox="0 0 24 24"><path d="M20 3H4v10c0 2.21 1.79 4 4 4h6c2.21 0 4-1.79 4-4v-3h2c1.11 0 2-.89 2-2V5c0-1.11-.89-2-2-2zm0 5h-2V5h2v3zM4 19h16v2H4z"/></svg>`;
    const SVG_PREMIUM   = `<svg viewBox="0 0 24 24"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z"/></svg>`;
    const SVG_COINS     = `<svg viewBox="0 0 24 24"><path d="M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z"/></svg>`;
    const SVG_HELPER    = `<svg viewBox="0 0 24 24"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 3c1.93 0 3.5 1.57 3.5 3.5S13.93 13 12 13s-3.5-1.57-3.5-3.5S10.07 6 12 6zm7 13H5v-.23c0-.62.28-1.2.76-1.58C7.47 15.82 9.64 15 12 15s4.53.82 6.24 2.19c.48.38.76.97.76 1.58V19z"/></svg>`;
    const SVG_CHEVRON   = `<svg viewBox="0 0 24 24"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>`;
    const SVG_PROFILE   = `<svg viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>`;
    const SVG_REQUESTS_NAV = `<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 12H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z"/></svg>`;
    const SVG_HELPERS_NAV  = `<svg viewBox="0 0 24 24"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg>`;
    const SVG_CONTESTS_NAV = `<svg viewBox="0 0 24 24"><path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/></svg>`;
    const SVG_FAQ_NAV      = `<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z"/></svg>`;
    const SVG_RULES_NAV    = `<svg viewBox="0 0 24 24"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>`;
    const SVG_MORE         = `<svg viewBox="0 0 24 24"><path d="M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>`;
    const SVG_VIEW         = `<svg viewBox="0 0 24 24"><path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/></svg>`;

    // Структура профильного меню
    const PROFILE_MENU = {
        top: [
            { label: 'Улучшить аккаунт', href: '/home/premium/coins', svg: SVG_PREMIUM, card: true },
            { label: 'Купить монеты',     href: '/home/money',          svg: SVG_COINS,   card: true },
        ],
        flat: [
            { label: 'Мои новости',       href: '/home/news',      svg: SVG_NEWS    },
            { label: 'Мой профиль',       href: null,              svg: SVG_PROFILE, id: 'myprofile' },
            { label: 'Личные сообщения',  href: '/home/messaging', svg: SVG_MSG     },
        ],
        groups: [
            {
                label: 'Бейджи', svg: SVG_BADGE,
                items: [
                    { label: 'Создать бейдж',     href: '/home/badges/create'       },
                    { label: 'Мои бейджи',        href: '/home/badges'              },
                    { label: 'Популярные бейджи', href: '/home/badges/popular/week' },
                ],
            },
            {
                label: 'Кабинет автора', svg: SVG_PEN,
                items: [
                    { label: 'Добавить фанфик',      href: '/home/addfic'            },
                    { label: 'Мои фанфики',          href: '/home/myfics'            },
                    { label: 'Мой блог',             href: '/home/blog'              },
                    { label: 'Отзывы',               href: '/home/comments'          },
                    { label: 'История изменений',    href: '/home/versions'          },
                    { label: 'Сообщения об ошибках', href: '/home/typos'             },
                ],
            },
            {
                label: 'Кабинет читателя', svg: SVG_READED,
                items: [
                    { label: 'Сборники',              href: '/home/collections'   },
                    { label: 'Закладки',              href: '/home/bookmarks'     },
                    { label: 'Обсуждения',            href: '/home/fallows/fanfics' },
                    { label: 'Подписки на авторов',   href: '/home/favourites'    },
                    { label: 'Понравившиеся работы',  href: '/home/liked_fanfics' },
                    { label: 'Прочитанные работы',    href: '/home/readedList'    },
                    { label: 'История подписок',      href: '/home/followList'    },
                    { label: 'Просмотренные работы',  href: '/home/visitedList'   },
                    { label: 'Мои ленты',             href: '/home/feeds'         },
                ],
            },
            {
                label: 'Кабинет помощника', svg: SVG_HELPER,
                items: [
                    { label: 'Анкета помощника',    href: '/home/questionary/beta/show'    },
                    { label: 'Фанфики помощника',   href: '/home/assistant_fanfics/coauthor' },
                ],
            },
            {
                label: 'Заявки', svg: SVG_REQUEST,
                items: [
                    { label: 'Добавить заявку',              href: '/home/requests/add'         },
                    { label: 'Мои заявки',                   href: '/home/my_requests'          },
                    { label: 'Фанфики по моим заявкам',      href: '/home/my_requests_fanfics'  },
                    { label: 'Интересные заявки',            href: '/home/liked_requests'       },
                    { label: 'Заявки в закладках',           href: '/home/bookmarked_requests'  },
                ],
            },
            {
                label: 'Связь', svg: SVG_SUPPORT,
                items: [
                    { label: 'Служба поддержки',    href: '/home/support'    },
                    { label: 'Системные сообщения', href: '/sysmessages'     },
                    { label: 'Новости сайта',       href: '/sitenews'        },
                ],
            },
            {
                label: 'Разделы', svg: SVG_MORE,
                items: [
                    { label: 'Заявки',    href: '/requests'               },
                    { label: 'Помощники', href: '/questionary/beta/search' },
                    { label: 'Конкурсы',  href: '/competitions'            },
                    { label: 'FAQ',       href: '/faq'                     },
                    { label: 'Правила',   href: '/rules'                   },
                ],
            },
        ],
        footer: [
            { label: 'Настройки', href: '/home/settings', svg: SVG_SETTINGS },
            { label: 'Выйти',     href: '/logout',         svg: SVG_LOGOUT,  id: 'logout' },
        ],
    };

    function buildProfileSheet(profileInfo) {
        const scrim = document.createElement('div');
        scrim.id = 'm3-profile-scrim';
        scrim.addEventListener('click', () => closeProfileSheet(false));

        const sheet = document.createElement('div');
        sheet.id = 'm3-profile-sheet';

        // Ручка
        const handleRow = document.createElement('div');
        handleRow.className = 'm3-sheet-handle-row';
        handleRow.appendChild(Object.assign(document.createElement('div'), { className: 'm3-sheet-handle' }));
        sheet.appendChild(handleRow);

        const isLoggedIn = profileInfo.isLoggedIn;

        if (!isLoggedIn) {
            // Не залогинен — показываем только кнопку входа
            const loginRow = document.createElement('a');
            loginRow.className = 'm3-nav-row';
            loginRow.href = '/login';
            loginRow.innerHTML = `<span class="m3-nav-row-icon">${SVG_PROFILE}</span><span class="m3-nav-row-text">Войти в аккаунт</span>`;
            loginRow.addEventListener('click', () => closeProfileSheet(false));
            sheet.appendChild(loginRow);

            document.body.appendChild(scrim);
            document.body.appendChild(sheet);
            return;
        }
        // Шапка: аватар + никнейм
        const header = document.createElement('div');
        header.className = 'm3-profile-header';

        const avatarEl = document.createElement('div');
        avatarEl.className = 'm3-profile-avatar';
        const avatarImg = document.querySelector('.top-bar img, .btn-top-bar-profile-menu img');
        if (avatarImg && avatarImg.src) {
            const img = document.createElement('img');
            img.src = avatarImg.src;
            img.alt = profileInfo.name || '';
            avatarEl.appendChild(img);
        } else {
            avatarEl.innerHTML = SVG_PROFILE;
        }

        const nameCol = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'm3-profile-name';
        nameEl.id = 'm3-profile-sheet-name';
        nameEl.textContent = profileInfo.name || 'Профиль';
        nameCol.appendChild(nameEl);

        header.appendChild(avatarEl);
        header.appendChild(nameCol);
        sheet.appendChild(header);

        const SVG_ARROW = `<svg viewBox="0 0 24 24"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6z"/></svg>`;

        function makeRow(item, extraClass) {
            const a = document.createElement('a');
            a.className = 'm3-nav-row' + (extraClass ? ' ' + extraClass : '') + (item.id === 'logout' ? ' m3-logout' : '');
            a.href = (item.id === 'myprofile' && profileInfo.href && profileInfo.href !== '#')
                ? profileInfo.href
                : (item.href || '#');
            const iconEl = document.createElement('span');
            iconEl.className = 'm3-nav-row-icon';
            iconEl.innerHTML = item.svg || '';
            const textEl = document.createElement('span');
            textEl.className = 'm3-nav-row-text';
            textEl.textContent = item.label;
            const arrowEl = document.createElement('span');
            arrowEl.className = 'm3-nav-row-arrow';
            arrowEl.innerHTML = SVG_ARROW;
            a.append(iconEl, textEl, arrowEl);
            a.addEventListener('click', e => {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                const replaceEntry = profileSheetOpenedWithPush;
                closeProfileSheet(true);
                if (replaceEntry) location.replace(a.href); else location.assign(a.href);
            });
            return a;
        }


        // Плоские пункты
        PROFILE_MENU.flat.forEach(item => sheet.appendChild(makeRow(item)));

        // Коллапсируемые секции
        PROFILE_MENU.groups.forEach((group, idx) => {
            const sectionId = 'm3-profile-section-' + idx;
            let stored = null;
            try { stored = localStorage.getItem('m3ps_' + idx); } catch (_) {}
            const expanded = stored === 'open';

            // Заголовок секции — кнопка
            const sectionBtn = document.createElement('button');
            sectionBtn.className = 'm3-profile-section-btn' + (expanded ? ' expanded' : '');
            sectionBtn.setAttribute('aria-expanded', String(expanded));
            sectionBtn.setAttribute('aria-controls', sectionId);
            const sBtnIcon = document.createElement('span');
            sBtnIcon.className = 'm3-nav-row-icon';
            sBtnIcon.innerHTML = group.svg;
            const sBtnText = document.createElement('span');
            sBtnText.className = 'm3-nav-row-text';
            sBtnText.textContent = group.label;
            const sBtnChevron = document.createElement('span');
            sBtnChevron.className = 'm3-section-chevron';
            sBtnChevron.innerHTML = SVG_CHEVRON;
            sectionBtn.append(sBtnIcon, sBtnText, sBtnChevron);
            sheet.appendChild(sectionBtn);

            // Контейнер дочерних пунктов
            const sectionBody = document.createElement('div');
            sectionBody.className = 'm3-profile-section-body' + (expanded ? ' expanded' : '');
            sectionBody.id = sectionId;
            group.items.forEach(item => {
                const row = makeRow({ ...item, svg: '' }, 'm3-nav-row-sub');
                sectionBody.appendChild(row);
            });
            sheet.appendChild(sectionBody);

            sectionBtn.addEventListener('click', () => {
                const isOpen = sectionBtn.classList.toggle('expanded');
                sectionBody.classList.toggle('expanded', isOpen);
                sectionBtn.setAttribute('aria-expanded', String(isOpen));
                try { localStorage.setItem('m3ps_' + idx, isOpen ? 'open' : 'closed'); } catch (_) {}
            });
        });

        // Секция «Вид» — раскрывающаяся, с тоглами видимости блоков главной страницы
        const viewSectionId = 'm3-profile-view-section';
        let viewStored = null;
        try { viewStored = localStorage.getItem('m3ps_view'); } catch (_) {}
        const viewExpanded = viewStored === 'open';

        const viewBtn = document.createElement('button');
        viewBtn.className = 'm3-profile-section-btn' + (viewExpanded ? ' expanded' : '');
        viewBtn.setAttribute('aria-expanded', String(viewExpanded));
        viewBtn.setAttribute('aria-controls', viewSectionId);
        viewBtn.innerHTML = `<span class="m3-nav-row-icon">${SVG_VIEW}</span><span class="m3-nav-row-text">Вид</span><span class="m3-section-chevron">${SVG_CHEVRON}</span>`;
        sheet.appendChild(viewBtn);

        const viewBody = document.createElement('div');
        viewBody.className = 'm3-profile-section-body' + (viewExpanded ? ' expanded' : '');
        viewBody.id = viewSectionId;
        BLOCKS.forEach(block => {
            const key = SETTINGS_KEYS[block.key];
            const row = document.createElement('div');
            row.className = 'm3-nav-row m3-nav-row-sub m3-view-toggle-row';
            row.style.cursor = 'pointer';

            const textEl = document.createElement('span');
            textEl.className = 'm3-nav-row-text';
            textEl.textContent = block.label;

            const sw = document.createElement('div');
            sw.className = 'm3-sw' + (isHidden(key) ? '' : ' on');
            sw.setAttribute('role', 'switch');
            sw.setAttribute('aria-checked', String(!isHidden(key)));
            row.tabIndex = 0;
            row.setAttribute('aria-label', block.label);
            sw.innerHTML = '<div class="m3-sw-track"></div><div class="m3-sw-thumb"></div>';

            row.append(textEl, sw);
            row.addEventListener('click', () => {
                const nowHidden = isHidden(key);
                setHidden(key, !nowHidden);
                sw.classList.toggle('on', nowHidden);
                sw.setAttribute('aria-checked', String(nowHidden));
                applyBlock(block);
            });
            row.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); }
            });
            viewBody.appendChild(row);
        });
        viewBody.appendChild(buildZoomStepper());
        sheet.appendChild(viewBody);

        viewBtn.addEventListener('click', () => {
            const isOpen = viewBtn.classList.toggle('expanded');
            viewBody.classList.toggle('expanded', isOpen);
            viewBtn.setAttribute('aria-expanded', String(isOpen));
            try { localStorage.setItem('m3ps_view', isOpen ? 'open' : 'closed'); } catch (_) {}
        });

        // Футер: Настройки + Выйти
        PROFILE_MENU.footer.forEach(item => sheet.appendChild(makeRow(item)));

        document.body.appendChild(scrim);
        document.body.appendChild(sheet);
        bindSwipeToDismiss(sheet, () => closeProfileSheet(false));
    }

    let profileSheetOpenedWithPush = false;

    function openProfileSheet() {
        const info = getProfileInfo();

        // Если шит уже есть — проверяем не изменился ли статус авторизации.
        // Признак незалогиненного шита: нет #m3-profile-sheet-name (он создаётся только для залогиненных).
        const existingScrim = document.getElementById('m3-profile-scrim');
        const wasGuest = existingScrim && !document.getElementById('m3-profile-sheet-name');
        const isLoggedIn = info.isLoggedIn;

        if (existingScrim && wasGuest && isLoggedIn) {
            // Был гостевой шит, теперь залогинены — перестраиваем
            existingScrim.remove();
            const existingSheet = document.getElementById('m3-profile-sheet');
            if (existingSheet) existingSheet.remove();
            buildProfileSheet(info);
        } else if (!existingScrim || !document.getElementById('m3-profile-sheet')) {
            existingScrim?.remove();
            document.getElementById('m3-profile-sheet')?.remove();
            buildProfileSheet(info);
        }

        const scrim = document.getElementById('m3-profile-scrim');
        const sheet = document.getElementById('m3-profile-sheet');
        if (!scrim || !sheet) return;
        if (scrim.classList.contains('open')) return;

        // Обновляем имя если стало доступно
        if (info.name) {
            const nameEl = document.getElementById('m3-profile-sheet-name');
            if (nameEl) nameEl.textContent = info.name;
        }
        try {
            if (!history.state?.ficbookProfileSheet) history.pushState({ ficbookProfileSheet: true }, '');
            profileSheetOpenedWithPush = true;
        } catch (_) {
            profileSheetOpenedWithPush = false;
        }
        scrim.classList.add('open');
        sheet.classList.add('open');
        FicbookCore.focusModal(sheet);
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
    }

    function closeProfileSheet(fromPopstate) {
        const scrim = document.getElementById('m3-profile-scrim');
        const sheet = document.getElementById('m3-profile-sheet');
        if (!scrim || !sheet) return;
        if (!scrim.classList.contains('open')) return;
        scrim.classList.remove('open');
        sheet.classList.remove('open');
        FicbookCore.restoreModalFocus(sheet);
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
        // Сброс раскрытых секций — схлопываем DOM и чистим localStorage
        sheet.querySelectorAll('.m3-profile-section-btn.expanded').forEach(btn => {
            btn.classList.remove('expanded');
            btn.setAttribute('aria-expanded', 'false');
        });
        sheet.querySelectorAll('.m3-profile-section-body.expanded').forEach(body => {
            body.classList.remove('expanded');
        });
        try {
            PROFILE_MENU.groups.forEach((_, idx) => localStorage.removeItem('m3ps_' + idx));
            localStorage.removeItem('m3ps_view');
        } catch (_) {}
        if (!fromPopstate && profileSheetOpenedWithPush) {
            profileSheetOpenedWithPush = false;
            history.back();
        } else {
            profileSheetOpenedWithPush = false;
        }
    }

    FicbookCore.registerBackHandler(() => {
        const scrim = document.getElementById('m3-profile-scrim');
        if (!scrim?.classList.contains('open')) return false;
        closeProfileSheet(false);
        return true;
    });

    window.addEventListener('ficbook-native-resume', () => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (document.visibilityState !== 'visible') return;
        const scrim = document.getElementById('m3-profile-scrim');
        const sheet = document.getElementById('m3-profile-sheet');
        if (scrim?.classList.contains('open') && sheet?.classList.contains('open') && sheet.getClientRects().length) return;
        if (!profileSheetOpenedWithPush && !history.state?.ficbookProfileSheet && !scrim?.classList.contains('open') && !sheet?.classList.contains('open')) return;
        scrim?.classList.remove('open'); sheet?.classList.remove('open');
        document.documentElement.style.overflow = ''; document.body.style.overflow = '';
        profileSheetOpenedWithPush = Boolean(history.state?.ficbookProfileSheet);
    })));

    const TOP_CHIPS = [
        { label: 'Рекомендации', href: '/recommendation' },
        { label: 'Фанфики',      href: '/fanfiction' },
        { label: 'Авторы',       href: '/authors' },
        { label: 'ТОП',          href: '/popular-fanfics-376846' },
        { label: 'Заявки',       href: '/requests' },
        { label: 'Помощники',    href: '/questionary/beta/search', prefix: '/questionary/' },
        { label: 'Конкурсы',     href: '/competitions' },
        { label: 'Бейджи',       href: '/home/badges/popular/week', prefix: '/home/badges/' },
        { label: 'Помощь',       href: '/faq' },
    ];

    function getActiveChip() {
        for (const chip of TOP_CHIPS) {
            if (path === chip.href || path.startsWith(chip.prefix || chip.href + '/')) return chip.href;
        }
        return null;
    }
    function pageLabel() {
        const exact = { '/':'Главная', '/login':'Вход', '/register':'Регистрация', '/find':'Поиск',
            '/faq':'Вопросы и ответы', '/rules':'Правила', '/privacy':'Политика конфиденциальности', '/feedback':'Обратная связь' };
        if (exact[path]) return exact[path];
        const helper = path.match(/^\/questionary\/(beta|gamma|coauthor)\/search\/?$/);
        if (helper) return ({ beta:'Поиск беты', gamma:'Поиск гаммы', coauthor:'Поиск соавтора' })[helper[1]];
        if (/^\/readfic\/[^/]+\/comments\/?$/.test(path)) return 'Отзывы о работе';
        if (/^\/requests\/[^/]+\/?$/.test(path)) return 'Заявка';
        if (path.startsWith('/authors/')) {
            const tail = path.split('/').slice(3).join('/');
            return ({ 'blog':'Блог автора', 'profile/works':'Работы автора', 'series':'Серии автора', 'profile/beta':'Бета',
                'profile/requests':'Заявки автора', 'collections':'Сборники автора', 'presents':'Подарки автора',
                'rewards':'Награды автора', 'comments':'Отзывы автора', 'achievements':'Достижения автора' })[tail] ||
                (tail.startsWith('blog/') ? 'Запись в блоге' : 'Автор');
        }
        if (path.startsWith('/home/collections') || path.startsWith('/collections/')) return 'Сборники';
        if (path.startsWith('/tags/') || path.startsWith('/pairings/') || path.startsWith('/series/') || path.startsWith('/fanfiction/')) {
            const title = document.querySelector('main h1, .main-holder h1, h1.heading')?.textContent.replace(/\s+/g,' ').trim();
            if (title) return title.slice(0,300);
            return path.startsWith('/tags/') ? 'Метки' : path.startsWith('/pairings/') ? 'Пейринги' : path.startsWith('/series/') ? 'Серия' : 'Фанфики';
        }
        return TOP_CHIPS.find(chip => chip.href === getActiveChip())?.label || 'Разделы';
    }
    function updatePageLabel() {
        const node = document.getElementById('m3-sections-title'), label = pageLabel();
        if (node && node.textContent !== label) node.textContent = label;
    }

    function closeTopSections(restoreFocus = false) {
        const panel = document.getElementById('m3-chips-row');
        const toggle = document.getElementById('m3-sections-toggle');
        if (!panel || !toggle || panel.hidden) return false;
        const focusInside = panel.contains(document.activeElement);
        panel.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
        if (restoreFocus && focusInside) toggle.focus({ preventScroll: true });
        return true;
    }

    function buildTopBar() {
        const bar = document.createElement('div');
        bar.id = 'm3-top-bar';

        const activeHref = getActiveChip();
        const label = pageLabel();
        const toggle = document.createElement('button');
        toggle.id = 'm3-sections-toggle';
        toggle.type = 'button';
        toggle.setAttribute('aria-label', 'Разделы сайта');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-controls', 'm3-chips-row');
        const title = document.createElement('span');
        title.id = 'm3-sections-title';
        title.className = 'm3-sections-title';
        title.textContent = label;
        toggle.setAttribute('aria-describedby', title.id);
        const chevron = document.createElement('span');
        chevron.className = 'm3-sections-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.innerHTML = SVG_CHEVRON;
        toggle.append(title, chevron);
        bar.appendChild(toggle);

        const chipsRow = document.createElement('nav');
        chipsRow.id = 'm3-chips-row';
        chipsRow.setAttribute('aria-label', 'Разделы сайта');
        chipsRow.hidden = true;
        TOP_CHIPS.forEach(chip => {
            const a = document.createElement('a');
            a.className = 'm3-chip' + (chip.href === activeHref ? ' is-active' : '');
            a.href = chip.href;
            a.textContent = chip.label;
            if (chip.href === activeHref) a.setAttribute('aria-current', 'page');
            chipsRow.appendChild(a);
        });
        bar.appendChild(chipsRow);
        const openSections = () => {
            chipsRow.hidden = false;
            chipsRow.scrollTop = 0;
            toggle.setAttribute('aria-expanded', 'true');
        };
        toggle.addEventListener('click', () => { if (chipsRow.hidden) openSections(); else closeTopSections(); });
        toggle.addEventListener('keydown', event => {
            if (event.key === 'ArrowDown') {
                event.preventDefault(); openSections(); chipsRow.querySelector('a')?.focus({ preventScroll: true });
            }
        });
        chipsRow.addEventListener('click', event => { if (event.target.closest('a')) closeTopSections(); });
        document.addEventListener('pointerdown', event => {
            if (!toggle.contains(event.target) && !chipsRow.contains(event.target)) closeTopSections();
        }, { capture: true });
        document.addEventListener('click', event => {
            if (!toggle.contains(event.target) && !chipsRow.contains(event.target)) closeTopSections();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !event.defaultPrevented && closeTopSections(true)) event.preventDefault();
        });
        window.addEventListener('pagehide', () => closeTopSections());
        FicbookCore.registerBackHandler(() => {
            if (document.getElementById('m3-profile-scrim')?.classList.contains('open')) return false;
            return closeTopSections(true);
        });

        // Правая часть — placeholder кнопки поиска сразу + уведомления когда Vue смонтирует
        const searchRow = document.createElement('div');
        searchRow.id = 'm3-search-row';

        // Placeholder кнопки поиска — 44×44px как у уведомлений, заменится реальным .site-search
        const searchPlaceholder = document.createElement('div');
        searchPlaceholder.id = 'm3-search-placeholder';
        searchPlaceholder.className='m3-nav-placeholder';searchPlaceholder.setAttribute('aria-hidden','true');
        searchPlaceholder.innerHTML = SVG_SEARCH;
        const searchSlot=document.createElement('div');searchSlot.id='m3-search-slot';searchSlot.className='m3-nav-slot';searchSlot.append(searchPlaceholder);
        const notificationsSlot=document.createElement('div');notificationsSlot.id='m3-notifications-slot';notificationsSlot.className='m3-nav-slot';
        const notificationsPlaceholder=document.createElement('div');notificationsPlaceholder.id='m3-notifications-placeholder';notificationsPlaceholder.className='m3-nav-placeholder';notificationsPlaceholder.setAttribute('aria-hidden','true');
        notificationsPlaceholder.innerHTML='<svg viewBox="0 0 16 16"><path d="M8 1.287c-1.144 0-2.232.424-3.029 1.168-.794.742-1.232 1.738-1.232 2.766 0 2.31-.583 3.977-1.298 5.147-.283.464-.497.813-.646 1.07.242.005.563.005.978.005h10.452c.415 0 .736 0 .978-.005-.149-.257-.363-.606-.646-1.07-.715-1.17-1.298-2.838-1.298-5.147 0-1.028-.437-2.024-1.232-2.766C10.232 1.712 9.144 1.287 8 1.287zm-3.907.227C5.136.54 6.542 0 8 0c1.458 0 2.864.54 3.907 1.514 1.045.975 1.641 2.308 1.641 3.707 0 2.082.522 3.516 1.109 4.476l.008.013c.309.505.549.899.71 1.182.081.142.15.272.201.382.025.055.051.119.071.186a.838.838 0 0 1 .036.31c-.009.1-.028.263-.121.428a1.049 1.049 0 0 1-.302.327.842.842 0 0 1-.263.127 1.373 1.373 0 0 1-.188.039 4.126 4.126 0 0 1-.388.03c-.283.01-.678.01-1.179.01h-2.146v.174a3.096 3.096 0 0 1-6.192-.001v-.174H2.758c-.501 0-.896 0-1.179-.01a3.815 3.815 0 0 1-.388-.03 1.373 1.373 0 0 1-.188-.039.812.812 0 0 1-.263-.126 1.037 1.037 0 0 1-.302-.327 1.027 1.027 0 0 1-.121-.428.834.834 0 0 1 .036-.31c.02-.067.046-.13.071-.186.05-.111.12-.241.201-.382.161-.284.402-.678.712-1.185l.006-.01c.587-.96 1.109-2.394 1.109-4.476 0-1.4.596-2.732 1.641-3.707zM6.192 12.73v.174a1.808 1.808 0 0 0 3.616 0v-.174H6.192z"/></svg>';
        notificationsSlot.append(notificationsPlaceholder);
        const downloadsPlaceholder=document.createElement('div');downloadsPlaceholder.id='m3-downloads-placeholder';downloadsPlaceholder.className='m3-nav-placeholder';downloadsPlaceholder.setAttribute('aria-hidden','true');
        downloadsPlaceholder.innerHTML='<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v3h14v-3H5z"/></svg>';
        searchRow.append(searchSlot,notificationsSlot,downloadsPlaceholder);
        bar._m3ToolbarIcons=new Map([[searchSlot.id,searchPlaceholder],[notificationsSlot.id,notificationsPlaceholder]]);

        bar.appendChild(searchRow);

        return bar;
    }

    // ─── Bottom Nav ──────────────────────────────────────────────────────────────
    function getActiveTab(profileInfo) {
        if (path === '/' || path === '') return 'home';
        if (path.startsWith('/home/collections') || path.startsWith('/collections/')) return 'collections';
        const ownPath = profileInfo?.isLoggedIn && profileInfo.href !== '#' ? FicbookCore.httpUrl(profileInfo.href) : null;
        const own = ownPath && new URL(ownPath).pathname;
        if (own && (path === own || path.startsWith(own + '/'))) return 'profile';
        return null;
    }

    function getProfileInfo() {
        // Когда залогинен, ficbook показывает .user-menu в .top-bar (всегда в DOM).
        // Внутри — img[alt] с именем пользователя и аватар.
        // a[href="/logout"] появляется только когда дропдаун открыт (v-if), поэтому не надёжен.
        const userMenu = document.querySelector('.top-bar .user-menu');
        const isLoggedIn = !!userMenu;

        let name = '';
        let href = '#';

        if (isLoggedIn) {
            // Имя из alt аватара
            const img = userMenu.querySelector('.user-avatar img, .avatar-cropper img');
            if (img && img.alt) name = img.alt.trim();

            // Slug из script-тега (window.ficbook недоступен в content script из-за изоляции)
            const slugMatch = [...document.querySelectorAll('script')]
                .filter(s => s.textContent.includes('window.ficbook'))
                .map(s => s.textContent.match(/(?:['"]slug['"]|slug)\s*:\s*['"]([^'"]+)['"]/))
                .find(Boolean);
            const slug = slugMatch?.[1];
            if (slug) href = `/authors/${slug}`;
        }

        return { href, name, isLoggedIn };
    }

    // Presentation only: every profile action still checks the live site DOM.
    const profileCacheKey='ficbook_navigation_profile_v1';
    const profileStorage=FicbookCore.storage('sessionStorage');
    const savedProfile=FicbookCore.jsonRead(profileStorage,profileCacheKey);
    let cachedProfile=savedProfile && typeof savedProfile.name==='string' && savedProfile.name.trim() && savedProfile.name.length<=200 &&
        typeof savedProfile.href==='string' && (savedProfile.href==='#' || /^\/authors\/[^?#]+$/.test(savedProfile.href)) &&
        Number.isFinite(savedProfile.updated) && Date.now()-savedProfile.updated>=0 && Date.now()-savedProfile.updated<30*60000 ? savedProfile : null;
    if (/^\/(?:login|register|logout)(?:\/|$)/.test(path)) {
        cachedProfile=null;try{profileStorage?.removeItem(profileCacheKey);}catch(_){}
    }
    function displayProfileInfo() {
        const live=getProfileInfo();
        return live.name ? {...live,href:live.href==='#' && cachedProfile?.name===live.name ? cachedProfile.href : live.href} : cachedProfile ? {...cachedProfile,isLoggedIn:true} : live;
    }
    function clearProfileCache() {
        cachedProfile=null;try{profileStorage?.removeItem(profileCacheKey);}catch(_){}
    }
    function syncProfileLabel() {
        if (!navigationBottom || document.readyState==='loading') return;
        const live=getProfileInfo();
        const guest=!live.isLoggedIn && (path==='/login' || path==='/register' || !!document.querySelector('.top-bar a[href="/login"],.top-bar a[href="/register"]'));
        if (guest || (live.isLoggedIn && live.href!=='#' && cachedProfile?.href!=='#' && cachedProfile?.href!==live.href)) clearProfileCache();
        if (live.name) {
            const next={name:live.name.slice(0,200),href:live.href==='#' && cachedProfile?.name===live.name ? cachedProfile.href : live.href,updated:Date.now()};
            if (!cachedProfile || cachedProfile.name!==next.name || cachedProfile.href!==next.href || next.updated-cachedProfile.updated>60000) {
                cachedProfile=next;FicbookCore.jsonWrite(profileStorage,profileCacheKey,next);
            }
        }
        const display=guest ? {name:'',href:'#',isLoggedIn:false} : displayProfileInfo();
        const label=navigationBottom.querySelector('[data-tab="profile"] .m3-nav-label');
        navigationBottom.querySelector('[data-tab="profile"]').removeAttribute('aria-disabled');
        const text=display.name || (live.isLoggedIn ? '' : 'Профиль');
        if (label.textContent!==text) label.textContent=text;
        navigationBottom.querySelectorAll('a[data-tab]').forEach(link=>{
            const active=link.dataset.tab===getActiveTab(display);
            if (link.classList.contains('is-active')!==active) link.classList.toggle('is-active',active);
            if (active && link.getAttribute('aria-current')!=='page') link.setAttribute('aria-current','page');
            else if (!active && link.hasAttribute('aria-current')) link.removeAttribute('aria-current');
        });
    }
    document.addEventListener('click',event=>{
        const link=event.target.closest?.('a[href]');
        if (!link || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const href=FicbookCore.ficbookUrl(link.href);
        if (href && new URL(href).pathname.replace(/\/$/,'')==='/logout') clearProfileCache();
    },{capture:true});

    const SVG_HOME = `<svg viewBox="0 0 24 24"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>`;
    const SVG_COLLECTIONS = `<svg viewBox="0 0 24 24"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H8V4h12v12zM10 9h8v2h-8zm0 3h4v2h-4zm0-6h8v2h-8z"/></svg>`;

    function buildNav(profileInfo) {
        const active = getActiveTab(profileInfo);
        const nav = document.createElement('nav');
        nav.id = 'm3-bottom-nav';

        const tabs = [
            { id: 'home',        href: '/',                 label: 'Главная',              svg: SVG_HOME },
            { id: 'collections', href: '/home/collections', label: 'Сборники',             svg: SVG_COLLECTIONS },
            { id: 'profile',     href: null,                label: profileInfo.name || (document.readyState==='loading' ? '' : 'Профиль'), svg: SVG_PROFILE },
        ];

        tabs.forEach(tab => {
            const a = document.createElement('a');
            a.href = tab.href || '#';
            a.dataset.tab = tab.id;
            if (tab.id === 'profile') {
                if(document.readyState==='loading')a.setAttribute('aria-disabled','true');
                a.addEventListener('click', e => {
                    e.preventDefault();
                    if(document.readyState==='loading')return;
                    const info = getProfileInfo();
                    if (!info.isLoggedIn) {
                        window.location.href = '/login';
                    } else {
                        openProfileSheet();
                    }
                });
            }
            if (tab.id === active) { a.classList.add('is-active'); a.setAttribute('aria-current','page'); }

            const indicator = document.createElement('span');
            indicator.className = 'm3-nav-indicator';

            const iconWrap = document.createElement('span');
            iconWrap.className = 'm3-nav-icon';
            iconWrap.innerHTML = tab.svg;

            const label = document.createElement('span');
            label.className = 'm3-nav-label';
            label.textContent = tab.label;

            a.append(indicator, iconWrap, label);
            nav.appendChild(a);
        });

        return nav;
    }

    // Retain native nodes and Vue instances; unknown structures keep the original layout.
    const disclosureRecords = new Map();
    const disclosureState = new Map();
    const wideSidebar = window.matchMedia('(min-width:768px)');
    let disclosureId = 0, disclosureOrder = 0;
    function disclosureExpanded(record) {
        if (record.expanded) return true;
        if (record.kind !== 'filters' || !wideSidebar.matches) return false;
        const sidebar = record.node.closest('.page-with-sidebar');
        const first = sidebar && [...sidebar.children].find(node => !node.matches('[data-m3-owned="disclosure"]'));
        return Boolean(first && (first === record.node || first.contains(record.node)));
    }
    function disclosureSummary(node, kind) {
        if (kind === 'author') return node.querySelector('li.active .link-txt, a[aria-current="page"], li.active a')?.textContent.replace(/\s+/g,' ').trim() || 'Информация';
        const values = [];
        node.querySelectorAll('input:not([type="hidden"]):not([type="password"]), select, textarea').forEach(field => {
            if (field.disabled || ['button','submit','reset','file'].includes(field.type)) return;
            let value;
            if (['checkbox','radio'].includes(field.type)) {
                if (!field.name || field.name.endsWith('_search_options')) return;
                if (!field.checked) return;
                value = field.labels?.[0]?.textContent;
            } else if (field.tagName === 'SELECT') {
                if (!field.value) return;
                value = [...field.selectedOptions].map(option => option.textContent).join(', ');
            } else value = field.value;
            value = value?.replace(/\s+/g,' ').trim();
            if (value && !values.includes(value)) values.push(value);
        });
        return values.slice(0,3).join(' · ') + (values.length > 3 ? ' · ещё ' + (values.length - 3) : '');
    }
    function setDisclosure(record, expanded, focus = false) {
        record.expanded = Boolean(expanded);
        disclosureState.set(record.kind,record.expanded);
        if (expanded) record.order = ++disclosureOrder;
        const visible = disclosureExpanded(record);
        record.node.dataset.m3Collapsed = String(!visible);
        record.button.setAttribute('aria-expanded', String(visible));
        if (!visible && (focus || record.node.contains(document.activeElement))) record.button.focus({preventScroll:true});
    }
    function syncDisclosures() {
        const candidates = new Map();
        if (path === '/requests' || path === '/find' || /^\/questionary\/[^/]+\/search\/?$/.test(path)) {
            document.querySelectorAll('form.search-form, form.find-form, form:has(> .filter-group)').forEach(node => {
                if (node.querySelector('.filter-group') && !node.querySelector('article, .request-card, #content') && !node.closest('[data-m3-owned], dialog, .modal')) candidates.set(node,'filters');
            });
        }
        const author = path.match(/^\/authors\/[^/]+/);
        const knownAuthorMenus = document.querySelectorAll('.sidebar-nav-list');
        if (author) (knownAuthorMenus.length ? knownAuthorMenus : document.querySelectorAll('nav, ul')).forEach(node => {
            if (node.closest('[data-m3-owned], #m3-top-bar, #m3-bottom-nav')) return;
            const links = [...node.querySelectorAll('a[href]')];
            if (links.length < 4 || node.querySelector('form, article')) return;
            if (links.every(link => {
                const href = FicbookCore.ficbookUrl(link.getAttribute('href'));
                return href && (new URL(href).pathname === author[0] || new URL(href).pathname.startsWith(author[0] + '/'));
            })) {
                const sections = new Set(links.map(link => new URL(link.href).pathname.slice(author[0].length).split('/')[1] || 'info'));
                if (sections.size >= 3) candidates.set(node,'author');
            }
        });
        for (const [node, kind] of candidates) if (kind === 'author' && [...candidates].some(([child, type]) => type === 'author' && child !== node && node.contains(child))) candidates.delete(node);
        for (const [node, record] of disclosureRecords) if (!node.isConnected || !candidates.has(node)) {
            record.button.remove();
            node.removeAttribute('data-m3-disclosure'); node.removeAttribute('data-m3-collapsed');
            if (record.assignedId === node.id) { if (record.originalId) node.id = record.originalId; else node.removeAttribute('id'); }
            disclosureRecords.delete(node);
        }
        for (const [node, kind] of candidates) {
            let record = disclosureRecords.get(node);
            if (!record) {
                const button = document.createElement('button'); button.type = 'button'; button.className = 'm3-disclosure-toggle'; button.dataset.m3Owned = 'disclosure';
                const text = document.createElement('span'), title = document.createElement('span'), summary = document.createElement('small');
                title.textContent = kind === 'filters' ? 'Фильтры' : 'Разделы автора'; summary.className = 'm3-disclosure-summary';
                text.append(title, summary); button.append(text); button.insertAdjacentHTML('beforeend', SVG_CHEVRON);
                record = {node, kind, button, summary, expanded:disclosureState.get(kind) === true, order:++disclosureOrder, originalId:node.id, assignedId:null};
                disclosureRecords.set(node, record);
                button.addEventListener('click', () => setDisclosure(record, !record.expanded));
            }
            if (!node.id || document.getElementById(node.id) !== node) {
                do { node.id = 'm3-disclosure-' + (++disclosureId); } while (document.getElementById(node.id) !== node);
                record.assignedId = node.id;
            }
            record.button.setAttribute('aria-controls', node.id);
            const summary = disclosureSummary(node, kind); if (record.summary.textContent !== summary) record.summary.textContent = summary;
            record.summary.hidden = !summary;
            if (record.button.nextElementSibling !== node) node.before(record.button);
            if (node.dataset.m3Disclosure !== kind) node.dataset.m3Disclosure = kind;
            const visible = disclosureExpanded(record);
            if (node.dataset.m3Collapsed !== String(!visible)) node.dataset.m3Collapsed = String(!visible);
            if (record.button.getAttribute('aria-expanded') !== String(visible)) record.button.setAttribute('aria-expanded',String(visible));
            if (!visible && node.contains(document.activeElement)) record.button.focus({preventScroll:true});
        }
        const buttons = new Set([...disclosureRecords.values()].map(record => record.button));
        document.querySelectorAll('button[data-m3-owned="disclosure"]').forEach(button => { if (!buttons.has(button)) button.remove(); });
    }
    wideSidebar.addEventListener('change', syncDisclosures);
    function focusedDisclosure(target) {
        return [...disclosureRecords.values()].find(record => record.node.contains(target));
    }
    for (const event of ['input','change','reset']) document.addEventListener(event, e => {
        const record = focusedDisclosure(e.target); if (!record) return;
        queueMicrotask(() => { const text = disclosureSummary(record.node,record.kind); if (record.summary.textContent !== text) record.summary.textContent = text; record.summary.hidden = !text; });
    });
    document.addEventListener('invalid', e => { const record = focusedDisclosure(e.target); if (record) setDisclosure(record,true); }, true);
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        const record = focusedDisclosure(e.target); if (record?.expanded && record.button.getClientRects().length) { setDisclosure(record,false,true); e.preventDefault(); }
    });
    FicbookCore.registerBackHandler(() => {
        if (document.querySelector('#m3-profile-scrim.open, #m3-chips-row:not([hidden]), dialog[open], .modal.show')) return false;
        const record = [...disclosureRecords.values()].filter(item => item.expanded && item.node.isConnected && item.button.getClientRects().length).sort((a,b) => b.order-a.order)[0];
        if (!record) return false;
        setDisclosure(record,false,true); return true;
    });
    const compactRecords = new WeakMap();
    let compactId = 0;
    function metadataLabel(node) {
        return (node.querySelector(':scope > dt, :scope > strong')?.textContent || '').replace(/\s+/g, ' ').trim();
    }
    const PAIRING_LABEL = /п[еэ]йринг|персонаж/i;
    function secondaryMetadata(node) {
        // Only known secondary fields may be hidden. New/unfamiliar labels remain visible.
        return /^(?:размер|дата|примечания|посвящение|заметки)(?:\s|:|$)/i.test(metadataLabel(node));
    }
    function tagsContainer(node) {
        return node.matches('.tags') || /^(?:метки|теги)\s*:/i.test(metadataLabel(node)) ||
            (!PAIRING_LABEL.test(metadataLabel(node)) && !!node.querySelector('a.tag[href]'));
    }
    function workLink(node) {
        const href = node?.getAttribute('href');
        const route = href && FicbookCore.ficbookUrl(href) && FicbookCore.readRoute(href);
        return route && !route.partId ? route : null;
    }
    function compactCard(card) {
        applySpoilerTags(card);
        const old = compactRecords.get(card);
        const heading = card.querySelector('h2, h3');
        const title = heading?.querySelector('a[href]');
        const route = workLink(title);
        const layout = heading?.parentElement;
        const info = layout && [...layout.children].find(n => n !== heading && n.querySelector(':scope > dl > dt'));
        const rows = info ? [...info.children].filter(n => n.tagName === 'DL') : [];
        const author = rows.find(n => /^(автор|авторы|автор оригинала)\s*:/i.test(n.querySelector('dt')?.textContent.trim() || ''));
        const fandom = rows.find(n => /^(?:фэндом(?:ы)?|вселенная|вселенные)\s*:/i.test(metadataLabel(n)));
        const description = info?.querySelector(':scope > .fanfic-description') ||
            (info && [...info.children].find(n => n.querySelector('.fanfic-description-text')));
        const badges = info?.querySelector(':scope > .fanfic-badges');
        const side = info?.querySelector(':scope > .side-section');
        const tagGroups = info ? [...info.children].filter(n => ![description, author, fandom, badges, side].includes(n) && tagsContainer(n)) : [];
        const details = rows.filter(n => n !== author && n !== fandom && !tagGroups.includes(n) && secondaryMetadata(n));
        const scanRows = rows.filter(n => n !== author && n !== fandom && !tagGroups.includes(n) && !details.includes(n));
        // The site can use numeric and UUID aliases for the same work.
        const cover = side && [...side.children].find(n => n.tagName === 'A' && workLink(n) && n.querySelector('img') &&
            (workLink(n).ficId === route?.ficId || (n.querySelector('.fanfic-hat-cover-picture') && n.querySelector('img').alt.trim() === title?.textContent.trim())));
        const menus = side ? [...side.children].filter(n => n !== cover) : [];
        const knownSide = menus.length <= 1 && menus.every(n => n.matches('.fanfic-more-dropdown, .fanfic-more-actions') || n.querySelector('.slide-out-dropdown'));
        const knownInfo = info && [...info.children].every(n => rows.includes(n) || [description, badges, side].includes(n) || tagGroups.includes(n));
        if (!old) {
            if (layout) [...layout.children].filter(n => n.dataset.m3Owned === 'card').forEach(n => n.remove());
            card.removeAttribute('data-m3-compact'); card.removeAttribute('data-m3-expanded');
            card.querySelectorAll('[data-m3-card]').forEach(n => n.removeAttribute('data-m3-card'));
        }
        const valid = route && title.textContent.trim() && author && description && knownSide && knownInfo &&
            layout.parentElement === card && [...layout.children].every(n => n === heading || n === info || old?.owned.includes(n));
        const nodes = valid ? [layout, heading, info, author, fandom, description, badges, side, cover, ...menus, ...rows, ...tagGroups].filter(Boolean) : [];
        const scanRoles = new Map([...scanRows.map(n => [n, PAIRING_LABEL.test(metadataLabel(n)) ? 'pairings' : 'metadata']), ...tagGroups.map(n => [n, 'tags']), ...details.map(n => [n, 'detail'])]);
        if (old && valid && old.url === route.url && old.nodes.length === nodes.length && old.nodes.every((n, i) => n === nodes[i] && n.dataset.m3Card === old.roles.get(n)) &&
            [...scanRoles].every(([node, role]) => old.roles.get(node) === role) &&
            card.dataset.m3Compact === 'true' && card.dataset.m3Expanded === String(old.expanded) && old.button.isConnected &&
            old.owned.every(n => n.dataset.m3Owned === 'card') && old.button.dataset.m3Card === 'toggle' && old.button.getAttribute('aria-expanded') === String(old.expanded)) {
            const placeholder = old.owned.find(n => n.classList.contains('m3-cover-placeholder'));
            if (placeholder) placeholder.setAttribute('aria-label', title.textContent.trim());
            FicbookCore.rememberWork({ ficId: route.ficId, title: title.textContent, coverUrl: FicbookCore.imageUrl(cover?.querySelector('img')) });
            return;
        }
        const expanded = Boolean(old && route && old.ficId === route.ficId && old.expanded);
        if (old) {
            old.abort.abort();
            old.nodes.forEach(n => { n.removeAttribute('data-m3-card'); if (old.ids.get(n) === n.id) n.removeAttribute('id'); });
            old.owned.forEach(n => n.remove());
            card.removeAttribute('data-m3-compact'); card.removeAttribute('data-m3-expanded');
            compactRecords.delete(card);
        }
        if (!valid) return;
        const mark = (node, role) => { if (node) node.dataset.m3Card = role; };
        mark(layout, 'layout'); mark(info, 'flat'); mark(side, 'flat');
        mark(heading, 'title'); mark(author, 'author'); mark(fandom, 'fandom');
        mark(badges, 'badges'); mark(description, 'description'); mark(cover, 'cover');
        menus.forEach(n => mark(n, 'menu'));
        scanRoles.forEach((role, node) => mark(node, role));
        const ids = new Map();
        [description, ...details].forEach(n => {
            if (!n.id || document.getElementById(n.id) !== n) {
                do { n.id = 'm3-card-detail-' + (++compactId); } while (document.getElementById(n.id) !== n);
                ids.set(n, n.id);
            }
        });
        details.forEach(n => mark(n, 'detail'));
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.m3Owned = 'card'; button.dataset.m3Card = 'toggle';
        button.setAttribute('aria-controls', [description, ...details].map(n => n.id).join(' '));
        const setExpanded = value => {
            card.dataset.m3Expanded = String(value); button.setAttribute('aria-expanded', String(value));
            button.textContent = value ? 'Свернуть' : 'Подробнее';
            const record = compactRecords.get(card);
            if (record?.button === button) record.expanded = value;
        };
        button.addEventListener('click', event => { event.stopPropagation(); setExpanded(card.dataset.m3Expanded !== 'true'); });
        const abort = new AbortController();
        description.addEventListener('focusin', () => setExpanded(true), { signal:abort.signal });
        layout.appendChild(button);
        const owned = [button];
        if (!cover) {
            const placeholder = document.createElement('a');
            placeholder.href = title.href; placeholder.dataset.m3Owned = 'card'; placeholder.dataset.m3Card = 'cover';
            placeholder.className = 'm3-cover-placeholder'; placeholder.appendChild(FicbookCore.createBookIcon());
            placeholder.setAttribute('aria-label', title.textContent.trim());
            layout.appendChild(placeholder); owned.push(placeholder);
        }
        card.dataset.m3Compact = 'true'; setExpanded(expanded);
        compactRecords.set(card, { ficId:route.ficId, url:route.url, nodes, roles:new Map(nodes.map(n => [n, n.dataset.m3Card])), ids, owned, button, abort, expanded:Boolean(expanded) });
        FicbookCore.rememberWork({ ficId:route.ficId, title:title.textContent, coverUrl:FicbookCore.imageUrl(cover?.querySelector('img')) });
    }
    const requestRecords = new WeakMap();
    const REQUEST_ROUTE = /^\/requests\/(?:\d+|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})\/?$/i;
    const PRESENTATION_CARDS = 'article, .request-card, [data-m3-request-card], section > div:has(> h3 a[href*="/requests/"])';
    function clearRequestPresentation(card, old) {
        if (old) {
            old.abort.abort();
            old.nodes.forEach(n => { n.removeAttribute('data-m3-request'); if (old.ids.get(n) === n.id) n.removeAttribute('id'); });
            old.owned.forEach(n => n.remove()); requestRecords.delete(card);
        } else {
            [...card.children].filter(n => n.dataset.m3Owned === 'request').forEach(n => n.remove());
            card.querySelectorAll('[data-m3-request]').forEach(n => n.removeAttribute('data-m3-request'));
        }
        card.removeAttribute('data-m3-request-card'); card.removeAttribute('data-m3-request-expanded');
    }
    function compactRequest(card) {
        const old = requestRecords.get(card);
        if (REQUEST_ROUTE.test(window.location.pathname)) { clearRequestPresentation(card, old); return; }
        applySpoilerTags(card);
        if (!old) clearRequestPresentation(card, null);
        const heading = card.querySelector(':scope > h3');
        const title = heading?.querySelector('a[href]');
        const href = title && FicbookCore.ficbookUrl(title.getAttribute('href'));
        const validUrl = href && REQUEST_ROUTE.test(new URL(href).pathname);
        const identity = validUrl ? new URL(href).pathname.replace(/\/$/, '') : null;
        const children = [...card.children].filter(n => !old?.owned.includes(n) && n.dataset.m3Owned !== 'request');
        const label = node => node.querySelector(':scope > strong')?.textContent.trim() || '';
        const author = children.find(n => /^Автор\s*:/i.test(label(n)));
        const fandom = children.find(n => /^(?:фэндом(?:ы)?|вселенная|вселенные)\s*:/i.test(label(n)));
        const separator = children.find(n => n.tagName === 'HR');
        const description = children.find(n => n.matches('div.word-break') && !label(n)) || separator?.nextElementSibling;
        const valid = validUrl && title.textContent.trim() && author && description?.matches('div, p') && !label(description) &&
            !description.querySelector('button, input, select, textarea, form, iframe');
        const tagGroups = valid ? children.filter(n => n !== description && n !== separator && !PAIRING_LABEL.test(label(n)) && tagsContainer(n)) : [];
        const pairings = valid ? children.filter(n => n !== description && PAIRING_LABEL.test(label(n))) : [];
        const details = valid ? children.filter(n => ![description, separator, ...tagGroups, ...pairings].includes(n) && secondaryMetadata(n)) : [];
        const nodes = valid ? [description, separator, fandom, ...tagGroups, ...pairings, ...details].filter(Boolean) : [];
        const roles = new Map([[description, 'description'], [separator, 'separator'], [fandom, 'fandom'], ...tagGroups.map(n => [n, 'tags']), ...pairings.map(n => [n, 'pairings']), ...details.map(n => [n, 'detail'])]);
        if (old && valid && old.url === href && old.nodes.length === nodes.length && old.nodes.every((n, i) => n === nodes[i] && n.dataset.m3Request === old.roles.get(n)) &&
            nodes.every(n => roles.get(n) === old.roles.get(n)) &&
            card.dataset.m3RequestCard === 'true' && card.dataset.m3RequestExpanded === String(old.expanded) && old.button.parentNode === card &&
            old.button.dataset.m3Request === 'toggle' && old.button.dataset.m3Owned === 'request' && old.button.getAttribute('aria-expanded') === String(old.expanded)) return;
        const expanded = Boolean(old && old.identity === identity && old.expanded);
        if (old) clearRequestPresentation(card, old);
        if (!valid) return;
        const ids = new Map();
        [description, ...details].forEach(n => {
            if (!n.id || document.getElementById(n.id) !== n) {
                do { n.id = 'm3-card-detail-' + (++compactId); } while (document.getElementById(n.id) !== n);
                ids.set(n, n.id);
            }
        });
        nodes.forEach(n => n.dataset.m3Request = roles.get(n));
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.m3Owned = 'request'; button.dataset.m3Request = 'toggle';
        button.setAttribute('aria-controls', [description, ...details].map(n => n.id).join(' '));
        const setExpanded = value => {
            card.dataset.m3RequestExpanded = String(value); button.setAttribute('aria-expanded', String(value));
            button.textContent = value ? 'Свернуть' : 'Подробнее';
            const record = requestRecords.get(card); if (record?.button === button) record.expanded = value;
        };
        button.addEventListener('click', event => { event.stopPropagation(); setExpanded(!requestRecords.get(card)?.expanded); });
        const abort = new AbortController();
        description.addEventListener('focusin', () => setExpanded(true), { signal:abort.signal });
        card.appendChild(button); card.dataset.m3RequestCard = 'true'; setExpanded(Boolean(expanded));
        requestRecords.set(card, { url:href, identity, nodes, roles:new Map(nodes.map(n => [n, n.dataset.m3Request])), ids, button, owned:[button], abort, expanded:Boolean(expanded) });
    }
    function adaptPresentationCard(card) {
        try {
            if (card.matches('.request-card, [data-m3-request-card]') || card.querySelector(':scope > h3 a[href*="/requests/"]')) compactRequest(card);
            else if (compactRecords.has(card) || card.matches('article.fanfic-inline, [data-m3-compact]') || workLink(card.querySelector('h2 a[href], h3 a[href]'))) compactCard(card);
        } catch (error) {
            console.warn('[Ficbook] Card adaptation failed', error.name || 'Error');
        }
    }
    function homeRails() {
        if (path !== '/') return;
        document.querySelectorAll('section.home-promo').forEach(section => {
            section.querySelectorAll('div').forEach(grid => {
                if (grid.closest('.swiper, .swiper-container, .fanfic-promo-carousel')) {
                    grid.removeAttribute('data-m3-rail'); return;
                }
                const children = [...grid.children];
                const cards = children.filter(n => n.tagName === 'A' && workLink(n) && n.querySelector('h3, h4'));
                const valid = grid.matches('.fanfic-promo-grid')
                    ? cards.length > 0 && cards.every(n => n.matches('.fanfic-promo-item'))
                    : cards.length >= 2 && cards.length === children.length;
                if (valid) grid.dataset.m3Rail = 'true'; else grid.removeAttribute('data-m3-rail');
            });
        });
    }
    const resumeLookups = new Set();
    let resumeLookupQueue = Promise.resolve();
    let resumeLookupAbort = new AbortController();
    window.addEventListener('pagehide', () => resumeLookupAbort.abort());
    window.addEventListener('pageshow', () => { if (resumeLookupAbort.signal.aborted) resumeLookupAbort = new AbortController(); });
    function enrichResume(items) {
        for (const item of items) {
            const needsIndex = item.pct === 1 && (!item.indexCheckedAt || (item.state === 'waiting' && Date.now() - item.indexCheckedAt > 15 * 60 * 1000));
            if ((!needsIndex && item.title !== 'Сохранённая работа' && item.coverUrl && item.partTitle) || resumeLookups.has(item.ficId) || resumeLookups.size >= 3 || resumeLookupAbort.signal.aborted) continue;
            resumeLookups.add(item.ficId);
            const signal = resumeLookupAbort.signal;
            resumeLookupQueue = resumeLookupQueue.then(() => {
                if (signal.aborted) return null;
                return FicbookCore.fetchHtml('/readfic/' + item.ficId, { signal, timeoutMs:6000, maxBytes:2 * 1024 * 1024 });
            }).then(result => {
                if (!result) return;
                const {doc,url} = result;
                if (signal.aborted || FicbookCore.readRoute(url)?.ficId !== item.ficId) return;
                const hat = doc.querySelector('section.fanfic-hat');
                if (!hat && !doc.querySelector('#content')) return;
                const title = (hat?.querySelector('h1') || doc.querySelector('h1.heading'))?.textContent;
                if (!title?.trim()) return;
                FicbookCore.rememberWork({ ficId:item.ficId, title:item.title === 'Сохранённая работа' ? title : item.title, coverUrl:FicbookCore.workCoverUrl(doc, url) });
                FicbookCore.rememberReadingIndex({ficId:item.ficId,...FicbookCore.readingIndex(doc,item.ficId,url)});
                const part = [...doc.querySelectorAll('.list-of-fanfic-parts a[href]')].find(link => {
                    const route = FicbookCore.readRoute(FicbookCore.httpUrl(link.getAttribute('href'), url));
                    return route?.ficId === item.ficId && route.partId === item.partId;
                });
                const partTitle = part?.querySelector('h3, .part-title')?.textContent || part?.textContent ||
                    (item.partId === 'root' && doc.querySelector('#content') ? doc.querySelector('.title-area h2')?.textContent : null);
                if (partTitle?.trim()) FicbookCore.rememberChapterTitle({ ficId:item.ficId, partId:item.partId, partTitle });
                renderHomeResume();
            }).catch(() => {}); // Offline/challenge pages retain the saved chapter and progress.
        }
    }
    let resumeView = null, resumeExpanded = false, resumeUndo = null, resumeUndoTimer = null;
    window.addEventListener('pagehide', () => { clearTimeout(resumeUndoTimer); resumeUndo = null; });
    function resumeHealthy() {
        if (!resumeView) return !document.getElementById('m3-home-resume');
        const { section, rail, links, toggle, feedback } = resumeView;
        return section.isConnected && document.getElementById(section.id) === section && section.querySelector('.m3-resume-rail') === rail &&
            section.contains(toggle) && section.contains(feedback) && feedback.querySelector('button') === resumeView.undo && rail.children.length === links.size && [...rail.children].every(entry => {
                const item = links.get(entry.dataset.resumeKey), link = entry.querySelector('.m3-resume-card'), text = link?.querySelector('.m3-resume-text'), cover = link?.querySelector('.m3-resume-cover');
                return item?.node === entry && item.link === link && link?.href === item.url && item.dismiss === entry.querySelector('.m3-resume-dismiss') && text?.children.length === 3 && cover &&
                    [...text.children].every((n, i) => n.textContent === item.text[i]) && cover.childElementCount === 1 &&
                    cover.dataset.src === item.coverUrl && (cover.firstElementChild.matches('img') ? cover.firstElementChild.getAttribute('src') === item.coverUrl :
                        cover.firstElementChild.matches('svg') && (!item.coverUrl || cover.dataset.failedSrc === item.coverUrl));
            });
    }
    function renderHomeResume() {
        if (path !== '/') return;
        if (!document.querySelector('section.home-promo, article.fanfic-inline, article[data-m3-compact], .categories-container')) {
            resumeView?.section.remove(); resumeView = null; return;
        }
        const all = FicbookCore.readReadingHistory({continuationsOnly:true}).filter(item => !item.hidden && item.state !== 'finished')
            .sort((a,b) => Number(a.state === 'waiting') - Number(b.state === 'waiting') || b.updatedAt - a.updatedAt);
        const items = resumeExpanded ? all : all.slice(0,5);
        let section = document.getElementById('m3-home-resume');
        if (!items.length && !resumeUndo) { section?.remove(); resumeView = null; return; }
        if (section && (section !== resumeView?.section || section.querySelector('.m3-resume-rail') !== resumeView?.rail || !section.contains(resumeView?.toggle) || !section.contains(resumeView?.feedback) || resumeView.feedback.querySelector('button') !== resumeView.undo || !section.querySelector('.m3-home-heading'))) {
            section.remove(); section = null; resumeView = null;
        }
        if (!section) {
            section = document.createElement('section'); section.id = 'm3-home-resume'; section.dataset.m3Owned = 'resume';
            const header = document.createElement('div'); header.className = 'm3-resume-header';
            const heading = document.createElement('h2'); heading.className = 'm3-home-heading'; heading.textContent = 'Продолжить чтение';
            const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'm3-resume-control'; toggle.setAttribute('aria-controls','m3-resume-rail');
            toggle.addEventListener('click', () => { resumeExpanded = !resumeExpanded; renderHomeResume(); if (!resumeExpanded) resumeView?.rail.scrollTo({left:0}); });
            header.append(heading,toggle);
            const rail = document.createElement('div'); rail.className = 'm3-resume-rail'; rail.id = 'm3-resume-rail';
            const feedback = document.createElement('div'); feedback.className = 'm3-resume-feedback'; feedback.setAttribute('role','status');
            const message = document.createElement('span'); message.textContent = 'Убрано из продолжения';
            const undo = document.createElement('button'); undo.type = 'button'; undo.className = 'm3-resume-control'; undo.textContent = 'Вернуть';
            undo.addEventListener('click', () => {
                if (!resumeUndo || !FicbookCore.restoreReading(resumeUndo)) return;
                clearTimeout(resumeUndoTimer); resumeUndo = null; renderHomeResume();
            });
            feedback.append(message,undo); section.append(header,rail,feedback);
            const topBar = document.getElementById('m3-top-bar');
            if (topBar) topBar.after(section);
            else (document.querySelector('main, .book-inner') || document.body).prepend(section);
            resumeView = {section,rail,toggle,feedback,undo,links:new Map()};
        }
        const {rail,toggle,feedback} = resumeView;
        toggle.hidden = all.length <= 5; toggle.textContent = resumeExpanded ? 'Свернуть' : 'Все (' + all.length + ')'; toggle.setAttribute('aria-expanded',String(resumeExpanded));
        feedback.hidden = !resumeUndo; rail.hidden = !items.length;
        const keys = new Set(), links = new Map();
        for (const item of items) {
            const key = item.ficId + '/' + item.partId; keys.add(key);
            let entry = [...rail.children].find(n => n.dataset.resumeKey === key);
            if (entry && (resumeView.links.get(key)?.node !== entry || resumeView.links.get(key)?.link !== entry.querySelector('.m3-resume-card') || resumeView.links.get(key)?.dismiss !== entry.querySelector('.m3-resume-dismiss') || !entry.querySelector('.m3-resume-cover') || entry.querySelector('.m3-resume-text')?.children.length !== 3 || !entry.querySelector('.m3-resume-dismiss'))) {
                entry.remove(); entry = null;
            }
            if (!entry) {
                entry = document.createElement('div'); entry.dataset.resumeKey = key; entry.className = 'm3-resume-entry';
                const link = document.createElement('a'); link.className = 'm3-resume-card';
                const cover = document.createElement('span'); cover.className = 'm3-resume-cover';
                const text = document.createElement('span'); text.className = 'm3-resume-text';
                text.append(document.createElement('strong'),document.createElement('span'),document.createElement('small')); link.append(cover,text);
                const dismiss = document.createElement('button'); dismiss.type = 'button'; dismiss.className = 'm3-resume-dismiss'; dismiss.title = 'Убрать из продолжения';
                dismiss.setAttribute('aria-label','Убрать из продолжения: ' + item.title);
                dismiss.innerHTML = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';
                dismiss.addEventListener('click', () => {
                    if (!FicbookCore.hideReading(item.ficId)) return;
                    resumeUndo = item.ficId; clearTimeout(resumeUndoTimer);
                    resumeUndoTimer = setTimeout(() => { resumeUndo = null; renderHomeResume(); },8000);
                    renderHomeResume(); resumeView?.feedback.querySelector('button')?.focus({preventScroll:true});
                });
                entry.append(link,dismiss); rail.appendChild(entry);
                link.addEventListener('click', event => {
                    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                    const current = FicbookCore.readReadingHistory({continuationsOnly:true}).find(x => x.ficId + '/' + x.partId === key);
                    if (current?.state === 'waiting') FicbookCore.consumeNavigationIntent();
                    else if (current) FicbookCore.setNavigationIntent(current.resumeUrl,{pct:current.resumePct});
                });
            }
            const link = entry.querySelector('.m3-resume-card'); link.href = item.resumeUrl;
            entry.querySelector('.m3-resume-dismiss').setAttribute('aria-label','Убрать из продолжения: ' + item.title);
            const chapter = item.state === 'next' ? (item.nextTitle ? 'Следующая глава: ' + item.nextTitle : 'Следующая глава') : item.partTitle || (item.partId === 'root' ? 'Сохранённое место' : 'Сохранённая глава');
            const progress = item.state === 'waiting' ? (item.workStatus === 'frozen' ? 'Работа заморожена' : 'Ожидание новых глав') : item.state === 'next' ? 'Продолжить чтение' : (item.pct < 1 ? Math.min(99,Math.round(item.pct * 100)) : 100) + '% прочитано';
            const values = [item.title,chapter,progress];
            links.set(key,{node:entry,link,dismiss:entry.querySelector('.m3-resume-dismiss'),url:item.resumeUrl,text:values,coverUrl:item.coverUrl || ''});
            [...link.querySelector('.m3-resume-text').children].forEach((n,i) => { if (n.textContent !== values[i]) n.textContent = values[i]; });
            const cover = link.querySelector('.m3-resume-cover');
            if (cover.dataset.src !== (item.coverUrl || '') || cover.childElementCount !== 1 ||
                (item.coverUrl && !cover.dataset.failedSrc && (!cover.firstElementChild.matches('img') || cover.firstElementChild.getAttribute('src') !== item.coverUrl))) {
                cover.dataset.src = item.coverUrl || ''; cover.replaceChildren(); delete cover.dataset.failedSrc;
                if (item.coverUrl) {
                    const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
                    img.addEventListener('error', () => { if (img.parentNode === cover && cover.dataset.src === item.coverUrl) { cover.dataset.failedSrc = item.coverUrl; cover.replaceChildren(FicbookCore.createBookIcon()); } },{once:true});
                    img.src = item.coverUrl; cover.append(img);
                } else cover.appendChild(FicbookCore.createBookIcon());
            }
        }
        [...rail.children].filter(n => !keys.has(n.dataset.resumeKey)).forEach(n => n.remove());
        items.forEach((item,i) => { const node = [...rail.children].find(n => n.dataset.resumeKey === item.ficId + '/' + item.partId); if (rail.children[i] !== node) rail.insertBefore(node,rail.children[i] || null); });
        resumeView.links = links; enrichResume(items);
    }
    let refreshPresentation = null;
    function initPresentation() {
        document.querySelectorAll(PRESENTATION_CARDS).forEach(adaptPresentationCard); homeRails(); renderHomeResume(); syncDisclosures(); updatePageLabel();
        let scheduled = false; const pending = new Set();
        function reconcile() {
            scheduled = false; observer.disconnect();
            try {
                ensureHomeStyle();
                pending.forEach(card => { if (card.isConnected) adaptPresentationCard(card); }); pending.clear();
                homeRails(); renderHomeResume(); syncDisclosures(); updatePageLabel();
            } finally {
                // One failed/removed component must never disable updates for the whole page.
                observe();
            }
        }
        const observer = new MutationObserver(mutations => {
            let homeChanged = !resumeHealthy(), interfaceChanged = false;
            for (const m of mutations) {
                const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
                if (target?.closest('[data-m3-owned], #m3-home-resume')) continue;
                if (target?.closest('[data-m3-disclosure], h1')) interfaceChanged = true;
                const card = target?.closest(PRESENTATION_CARDS); if (card) pending.add(card);
                for (const node of m.addedNodes) if (node.nodeType === 1) {
                    if (node.matches(PRESENTATION_CARDS)) pending.add(node);
                    node.querySelectorAll(PRESENTATION_CARDS).forEach(n => pending.add(n));
                    if (node.matches('form, .sidebar-nav-list, h1') || node.querySelector('form, .sidebar-nav-list, h1')) interfaceChanged = true;
                    if (path === '/' && (node.matches('section.home-promo') || node.querySelector('section.home-promo'))) homeChanged = true;
                }
                if (target?.closest('section.home-promo')) homeChanged = true;
                for (const node of m.removedNodes) if (node.nodeType === 1 &&
                    (node.id === 'm3-home-resume' || node.matches('section.home-promo') || node.querySelector('section.home-promo'))) homeChanged = true;
                for (const node of m.removedNodes) if (node.nodeType === 1 &&
                    (node.matches('[data-m3-disclosure], [data-m3-owned="disclosure"]') || node.querySelector('[data-m3-disclosure], [data-m3-owned="disclosure"]'))) interfaceChanged = true;
            }
            if ((!pending.size && !homeChanged && !interfaceChanged) || scheduled) return;
            scheduled = true;
            // Finish adapting newly mounted site content before its next paint.
            // Microtasks also run while a hidden page is preparing in the background.
            queueMicrotask(() => { if (scheduled) reconcile(); });
        });
        const observe = () => observer.observe(document.body, { childList:true, subtree:true, characterData:true, attributes:true,
            attributeFilter:['href', 'src', 'srcset', 'data-src', 'data-srcset', 'data-original', 'data-lazy-src', 'class', 'data-m3-rail', 'data-m3-compact', 'data-m3-card', 'data-m3-owned', 'data-m3-expanded', 'data-m3-request-card', 'data-m3-request', 'data-m3-request-expanded'] });
        observe(); window.addEventListener('storage', renderHomeResume);
        window.addEventListener('ficbook-offline-progress', renderHomeResume);
        const refresh = () => { document.querySelectorAll(PRESENTATION_CARDS).forEach(card => pending.add(card)); reconcile(); };
        refreshPresentation = refresh;
        const retryCovers = () => {
            document.querySelectorAll('.m3-resume-cover[data-failed-src]').forEach(cover => { delete cover.dataset.failedSrc; });
            refresh();
        };
        window.addEventListener('pageshow', retryCovers);
        window.addEventListener('online', retryCovers);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retryCovers(); });
    }

    // ─── Init ────────────────────────────────────────────────────────────────────
    let navigationTop = null, navigationBottom = null, initialized = false;
    const toolbarOrigins = new WeakMap();
    function isNotificationsControl(node) {
        if (node.matches('.notifications-dropdown') || node.querySelector('.notifications-dropdown')) return true;
        // An empty wrapper may be waiting for Vue; recheck it when its content arrives.
        if (node.matches('.d-contents') && !node.children.length && !node.textContent.trim()) return true;
        if (node.matches('a.btn-top-bar') && node.querySelector('.ic_bell, use[href$="#ic_bell"]')) return true;
        return [...node.querySelectorAll('button,a,[role="button"]')].some(control =>
            (control.getAttribute('aria-label') || control.textContent).toLocaleLowerCase().includes('уведомлен'));
    }
    function attachTopBarActions() {
        const searchSlot=document.getElementById('m3-search-slot'), notificationsSlot=document.getElementById('m3-notifications-slot');
        if (!searchSlot || !notificationsSlot) return;
        const actions=document.querySelector('.top-bar .top-bar-actions');
        for (const [slot,selector] of [[searchSlot,'.site-search'],[notificationsSlot,'.d-contents, .notifications-dropdown, a.btn-top-bar']]) {
            const icon=navigationTop?._m3ToolbarIcons?.get(slot.id);if(icon && icon.parentElement!==slot)slot.prepend(icon);
            const accepted = node => slot === searchSlot || isNotificationsControl(node);
            const previous = [...slot.children].find(node => node.matches(selector) && accepted(node));
            const candidates = [...(actions?.querySelectorAll(selector) || [])].filter(accepted);
            const populated = node => node.children.length || node.textContent.trim();
            const node = candidates.find(populated) || (previous && populated(previous) ? previous : null) || candidates[0] || previous;
            // A delayed guest login must stay in the native profile flow, never in the bell slot.
            for (const child of [...slot.children]) if (child !== icon && child.matches(selector) && !accepted(child)) {
                const origin = toolbarOrigins.get(child);
                if (origin?.parent.isConnected) origin.parent.insertBefore(child, origin.next?.parentElement === origin.parent ? origin.next : null);
                else if (actions) actions.appendChild(child);
            }
            if (node && node.parentElement!==slot) {
                if(previous && previous!==node)previous.remove();
                toolbarOrigins.set(node,{parent:node.parentElement,next:node.nextSibling});slot.appendChild(node);
            }
            const controls=node ? [node,...node.querySelectorAll('button,a,[role="button"],svg,input,i')] : [];
            const ready=controls.some(control=>!control.closest('.site-search-panel,.search-dropdown,.dropdown-menu,.notifications-dropdown-content,[role="menu"],[role="listbox"],[role="dialog"],[hidden],.hidden') &&
                (control.matches('svg,input,i') || (control.matches('button,a,[role="button"]') && (control.querySelector('svg,i') || control.textContent.trim()))));
            if(slot.hasAttribute('data-m3-action-ready')!==ready)slot.toggleAttribute('data-m3-action-ready',ready);
        }
    }
    function mountNavigation() {
        const parent = document.body || document.documentElement;
        if (!parent) return;
        navigationTop ||= buildTopBar();
        navigationBottom ||= buildNav(displayProfileInfo());
        if (navigationTop.parentElement !== parent) parent.prepend(navigationTop);
        if (navigationBottom.parentElement !== parent) parent.appendChild(navigationBottom);
        if (document.readyState!=='loading') attachTopBarActions();
        if (initialized) syncProfileLabel();
    }

    function init() {
        if (initialized) return;
        initialized = true;
        mountNavigation();
        updatePageLabel();
        removeAds();
        applyAllBlocks();
        tagCardsWithDirection();
        applyAllSpoilerTags();
        optimizeAllImages();
        observeAds();

        attachTopBarActions();
        initPresentation();
        syncProfileLabel();
        revealPage();
    }

    // Mount before DOMContentLoaded and retain the same controls through Vue
    // replacement and cached page returns. Reader routes never enter this script.
    const navigationObserver = new MutationObserver(records=>{
        const parent=document.body || document.documentElement;
        if (navigationTop?.parentElement!==parent || navigationBottom?.parentElement!==parent) {mountNavigation();return;}
        // Content/card updates cannot change the navigation identity or its native
        // controls. Avoid repeatedly scanning scripts for every article mutation.
        const relevant=records.some(record=>{
            const target=record.target.nodeType===1 ? record.target : record.target.parentElement;
            if(target?.closest('.top-bar,#m3-search-row,script'))return true;
            return [...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1 &&
                (node.matches('.top-bar,script') || node.querySelector('.top-bar,script')));
        });
        if(relevant)mountNavigation();
    });
    navigationObserver.observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['alt','href','class']});
    mountNavigation();
    function preparePresentation() {
        if (document.readyState==='loading' || !document.body || FicbookCore.readRoute()) return false;
        try {
            init(); if (!refreshPresentation) return false; adObserver.disconnect();
            ensureHomeStyle(); mountNavigation(); removeAds(); applyAllBlocks();
            refreshPresentation(); syncProfileLabel(); finishReveal();
            return Boolean(initialized && style.sheet && !style.sheet.disabled && !antiFoucStyle.isConnected &&
                navigationTop?.parentElement===document.body && navigationBottom?.parentElement===document.body);
        } catch (_) { return false; }
        finally { observeAds(); }
    }
    globalThis.FicbookHome = Object.freeze({prepare:preparePresentation});
    window.addEventListener('pageshow',preparePresentation);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
