// Shared browser fixtures and whole-script test environment.
// Network is intercepted; no account/site writes.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');

const dep = require('./dependencies.cjs');
const root = path.resolve(__dirname, '..');
const bundles = Object.fromEntries(['reader', 'home'].map(n => [n, fs.readFileSync(path.join(root, 'app/src/main/assets/ficbook_extension/ficbook_' + n + '.js'), 'utf8')]));
const prerequisites = ['vendor/purify.min.js', 'ficbook_core.js', 'ficbook_progress.js', 'ficbook_downloads.js'].map(name => fs.readFileSync(path.join(root, 'app/src/main/assets/ficbook_extension', name), 'utf8'));
const readerTestHook = /globalThis\.FicbookDownloads\?\.setParser\(extractWorkInfo\);(?=\r?\nwindow\.addEventListener\('ficbook-native-settings')/;
assert(readerTestHook.test(bundles.reader), 'Reader test hook must run after reader initialization');
const exposedReader = bundles.reader.replace(readerTestHook, "window.__audit = { settings, navigateToChapter, getFicParams, savePos, clearChapterProgress, positionTracker, getPaginationMetrics, openPaletteDialog, closePaletteDialog, openSettingsSheet, openTocSheet, closeTocSheet, sanitizeHtml, extractWorkInfo, get isNavigating(){return isNavigating;}, get isSpaNavigating(){return isSpaNavigating;}, get activePart(){return activeMountedPartId;}, get cardSnapshot(){return dockLazyState.workInfo;} };\nglobalThis.FicbookDownloads?.setParser(extractWorkInfo);").replace('} catch(e) { const s', '} catch(e) { window.__auditStartupError=String(e.stack); const s');
const script = s => '<script>' + s.replaceAll('</script', '<\\/script') + '</script>';
function selectBrowserCases(context) {
  if (!process.env.FICBOOK_BROWSER_CASE_ONLY) return;
  const pattern=new RegExp(process.env.FICBOOK_BROWSER_CASE_ONLY), run=context.test.bind(context);
  context.test=(name,...args)=>pattern.test(name) ? run(name,...args) : Promise.resolve();
}
function chapter(part, { navigation = true } = {}) {
  return '<section class="chapter-info"><h1 class="heading">Audit work</h1></section><div class="title-area"><h2>Part ' + part + '</h2></div>' +
    (navigation ? '<div class="navigation-to-fanfic-parts-container">' + (part > 1 ? '<a class="btn-prev" href="/readfic/123/' + (part - 1) + '#part_content">Назад</a>' : '') + (part < 3 ? '<a class="btn-next" href="/readfic/123/' + (part + 1) + '#part_content">Вперёд</a>' : '') + '</div>' : '') +
    '<div id="content" class="js-part-text" data-audit-part="' + part + '">' + Array.from({ length: 160 }, (_, i) => '<p>Paragraph ' + i + ' part ' + part + '. ' + 'Текст для проверки позиции чтения. '.repeat(12) + '</p>').join('') + '</div>';
}
function workCard(extra = '') {
  return '<section class="fanfic-hat"><h1 class="heading">Audit work</h1><a itemprop="author" href="/authors/a">Author</a>' + extra + '</section>' +
    '<ul class="list-of-fanfic-parts">' + [1, 2, 3].map(n => '<li class="part"><a class="part-link" href="/readfic/123/' + n + '"><div class="part-title"><h3>Part ' + n + '</h3></div></a></li>').join('') + '</ul>';
}
function homeBody() {
  return '<div class="top-bar"><div class="user-menu"><div class="user-avatar"><img alt="Audit Reader"></div></div><div class="top-bar-actions"><div class="site-search"></div><div class="d-contents"></div></div></div>' +
    '<main><p>Home</p></main><script>window.ficbook = {slug: "audit-reader"};</script>';
}
function scanTags(count=3) {
  return Array.from({length:count},(_,i)=>'<a class="tag'+(i===1?' hidden':'')+'" href="/tags/scan-'+i+'">'+(i===count-1&&count>3?'ОченьДлиннаяМетка'.repeat(12):'Метка '+i)+'</a>').join('');
}
function listCard({ id = '123', cover = true, renamed = false, manyTags = false, longFandom = false } = {}) {
  const html = '<article class="fanfic-inline"><div><h3 class="fanfic-inline-title"><a href="/readfic/' + id + '?premiumVisit=1">Название работы</a></h3><div class="fanfic-main-info">' +
    '<div class="fanfic-badges"><span class="ds-label ds-label-rating-R">R</span><button id="native-like" onclick="window.nativeLikes=(window.nativeLikes||0)+1">Нравится</button></div>' +
    '<div class="side-section"><div class="fanfic-more-dropdown"><div class="slide-out-dropdown"><button id="native-menu" onclick="window.nativeMenus=(window.nativeMenus||0)+1">Меню</button></div></div>' +
    (cover ? '<a href="/readfic/' + id + '?premiumVisit=1"><picture><img src="https://assets.teinon.net/cover.jpg" alt="Обложка" width="180"></picture></a>' : '') + '</div>' +
    '<dl class="fanfic-inline-info"><dt>Автор:</dt><dd><a href="/authors/a">Автор</a></dd></dl>' +
    '<dl class="fanfic-inline-info"><dt>Фэндом:</dt><dd><a href="/fanfiction/a">'+(longFandom?'Длинный фэндом / Название вселенной / Ещё один кроссовер':'Фэндом')+'</a></dd></dl>' +
    '<dl class="fanfic-inline-info"><dt>Пэйринг и персонажи:</dt><dd><a class="pairing-link" href="/pairings/a">Персонаж А/Персонаж Б</a></dd></dl>' +
    '<dl class="fanfic-inline-info"><dt>Персонажи:</dt><dd><a href="/characters/c">Герой В</a></dd></dl>' +
    '<dl class="fanfic-inline-info"><dt>Размер:</dt><dd>123 страницы</dd></dl>' +
    '<dl class="fanfic-inline-info"><dt>Дата обновления:</dt><dd>01.12.2026</dd></dl>' +
    '<dl class="fanfic-inline-info"><dt>Новое поле сайта:</dt><dd>Важные сведения</dd></dl>' +
    '<div class="tags"><a href="/tags/t" class="tag tag-spoiler hidden">Спойлер</a>'+scanTags(manyTags?24:3)+'</div>' +
    '<div class="fanfic-description"><div class="fanfic-description-text">' + 'Описание работы. '.repeat(30) + '<a href="/authors/b">Ссылка в описании</a></div></div>' +
    '</div></div><div id="native-hide">Native Vue sibling</div></article>';
  return renamed ? html.replaceAll('fanfic-inline-title', 'new-title').replaceAll('fanfic-main-info', 'new-info').replaceAll('fanfic-inline-info', 'new-meta') : html;
}
function homePromo() {
  return '<style>.fanfic-promo-item{aspect-ratio:2/3;position:relative;display:flex;flex-direction:column;justify-content:space-between;padding:6px;box-sizing:border-box;overflow:hidden}.fanfic-promo-item .fic-cover{position:absolute;inset:0;width:100%;height:100%;z-index:2}.fanfic-promo-item>.ds-label{position:relative;z-index:3;width:20px;height:20px;box-sizing:border-box;flex-shrink:0}.fanfic-promo-item .fic-data{position:relative;z-index:3;overflow:hidden;width:100%;box-sizing:border-box}.fanfic-promo-item h4{margin:0;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.fanfic-promo-item .fic-fandom{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style><section class="home-promo"><h1 class="heading-normal title">Книга фанфиков</h1><div class="fanfic-promo-grid">' + [123,456,789].map(id =>
    '<a class="fanfic-promo-item" href="/readfic/' + id + '?from_promo=1" onclick="window.promoClicks=(window.promoClicks||0)+1;return true"><span class="ds-label" title="Джен"><svg viewBox="0 0 12 12"><rect width="12" height="12" fill="green"/></svg></span><img class="fic-cover" src="https://assets.teinon.net/' + id + '.jpg"><div class="fic-data"><div class="fic-fandom">Фэндом</div><h4>Работа ' + id + '</h4></div></a>').join('') +
    '</div><a href="/buy-promo">Подробнее о промо</a></section>';
}
function requestCard({ id='888', renamed=false, manyTags=false, longFandom=false } = {}) {
  const html='<div class="request-card"><h3 class="text-t1"><a class="request-card-title" href="/requests/'+id+'?premiumVisit=1">Название заявки</a></h3>'+
    '<div class="d-flex"><a class="ds-label" href="/faq#about8">Горячая заявка</a><button class="ds-label" onclick="window.requestLikes=(window.requestLikes||0)+1">Нравится</button><a href="/home/addfic?request_id='+id+'">Написать работу</a></div>'+
    '<div><strong>Автор:</strong><a href="/authors/r">Автор заявки</a></div><div><strong>Фэндомы:</strong><a href="/fanfiction/r">'+(longFandom?'Большая вселенная / Длинный кроссовер / Третье название':'Фэндом')+'</a></div>'+
    '<div><strong>Направленности:</strong>Джен</div><div><strong>Рейтинг:</strong>R</div>'+
    '<div><strong>Пейринги и персонажи:</strong><a href="/pairings/r">Герой А/Герой Б</a></div>'+
    '<div><strong>Дата обновления:</strong>01.12.2026</div>'+
    '<div class="tags"><strong>Метки:</strong><a href="/tags/r/requests" class="tag tag-spoiler hidden">Спойлер</a>'+scanTags(manyTags?24:3)+'</div>'+
    '<hr class="ds-hr"><div class="word-break">'+ 'Описание заявки. '.repeat(45)+'<a href="/authors/source">Ссылка в описании</a></div></div>';
  return renamed?html.replace('class="request-card"','class="renamed-request"').replace('class="word-break"','class="new-summary"'):html;
}
function observerSafety() {
  return "window.__observerCount=0;window.__observerStopped=false;const realMO=MutationObserver;const obs=[];window.MutationObserver=class extends realMO{constructor(cb){super((m,o)=>{window.__observerCount++;if(window.__observerCount>=500){window.__observerStopped=true;obs.forEach(x=>x.disconnect());return;}cb(m,o);});obs.push(this);}};";
}
function documentHtml(body, { bootstrap = true, seed = {}, boundedObservers = false, homeSource = bundles.home } = {}) {
  if (/^\s*<!doctype/i.test(body)) {
    const inject=bootstrap ? script('for(const [k,v] of Object.entries(' + JSON.stringify(seed) + ')){localStorage.setItem(k,v);}') + (boundedObservers ? script(observerSafety()) : '') + prerequisites.map(script).join('') + script(exposedReader) + script(homeSource) : '';
    return body.replace(/<head\b[^>]*>/i, match=>match+inject);
  }
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    (bootstrap ? script('for(const [k,v] of Object.entries(' + JSON.stringify(seed) + ')){localStorage.setItem(k,v);}') + (boundedObservers ? script(observerSafety()) : '') + prerequisites.map(script).join('') + script(exposedReader) + script(homeSource) : '') + '</head><body>' + body + '</body></html>';
}


async function environment(browser, { initial = '/readfic/123/1', body, seed = {}, boundedObservers = false, responseFor, unavailableStorage = false, homeSource, colorScheme } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, ignoreHTTPSErrors: true, ...(colorScheme?{colorScheme}:{}) });
  if (unavailableStorage) await context.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, {
      configurable: true, get() { throw new DOMException('Blocked storage', 'SecurityError'); }
    });
  });
  const page = await context.newPage(), errors = [], requests = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    requests.push({ path: url.pathname, type: req.resourceType() });
    if (responseFor && await responseFor(route, url, req)) return;
    if (url.hostname !== 'ficbook.net' && url.hostname !== '127.0.0.1') return route.abort();
    const part = Number(url.pathname.split('/')[3] || 1);
    const pageBody = body === undefined ? (url.pathname.split('/')[3] ? chapter(part) : workCard()) : (typeof body === 'function' ? body(url) : body);
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: documentHtml(pageBody, { bootstrap: req.resourceType() === 'document', seed, boundedObservers, homeSource }) });
  });
  await page.goto(initial.startsWith('http') ? initial : 'https://ficbook.net' + initial, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForTimeout(350);
  if (process.env.FICBOOK_TEST_DEBUG) console.log('BOOTSTRAP', JSON.stringify(await page.evaluate(() => ({ url: location.pathname, reader: !!document.getElementById('clean-reader-container'), exposed: !!window.__audit, error: window.__auditStartupError, body: document.body.innerHTML.slice(0,300) }))));
  return { context, page, errors, requests };
}

async function scrollToFraction(page, fraction) {
  await page.evaluate(p => scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * p), fraction);
  await page.waitForTimeout(240);
}
async function nextViaUI(page) {
  await page.locator('.m3-fab').click(); await page.locator('.m3-connected-btn.next-btn').click();
  await page.waitForTimeout(320);
}

async function verifyHomeResumeRoundTrip({ page, errors }) {
  // Starts in chapter 2 after scrolling to 75%; all navigations retain real storage.
  await nextViaUI(page); await scrollToFraction(page, 0.4);
  const outgoing = await page.evaluate(() => Number(localStorage.getItem('fic_pos_123_3')));
  assert(Math.abs(outgoing - 0.4) < 0.025);
  await page.goto('https://ficbook.net/', { waitUntil:'domcontentloaded' }); await page.waitForTimeout(350);
  async function assertHome(part, pct) {
    assert.equal(await page.locator('.m3-resume-card').count(), 1);
    assert((await page.locator('.m3-resume-card').getAttribute('href')).endsWith('/' + part));
    assert.equal(await page.locator('.m3-resume-text > span').textContent(), 'Part ' + part);
    assert.equal(await page.locator('.m3-resume-cover').getAttribute('data-src'), 'https://assets.teinon.net/cover.jpg');
    assert(Math.abs(await page.evaluate(() => FicbookCore.readReadingHistory()[0].pct) - pct) < 0.025);
  }
  await assertHome('3', outgoing);
  await page.reload({ waitUntil:'domcontentloaded' }); await page.waitForTimeout(350);
  await assertHome('3', outgoing);
  await page.locator('.m3-resume-card').click(); await page.waitForTimeout(550);
  assert.equal(await page.locator('#content').getAttribute('data-audit-part'), '3');
  assert(Math.abs(await page.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight)) - outgoing) < 0.025);
  await scrollToFraction(page, 0.55);
  await page.goBack({ waitUntil:'domcontentloaded' }); await page.waitForTimeout(500);
  assert.equal(new URL(page.url()).pathname, '/'); await assertHome('3', 0.55);
  await page.locator('.m3-resume-card').click(); await page.waitForTimeout(500);
  assert(Math.abs(await page.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight)) - 0.55) < 0.025);
  await page.evaluate(() => __audit.clearChapterProgress('123', '3')); await page.waitForTimeout(350);
  assert(await page.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight)) < 0.025);
  await page.goto('https://ficbook.net/', { waitUntil:'domcontentloaded' }); await page.waitForTimeout(350);
  await assertHome('3', 0);
  // A complete removal of positions must not resurrect progress from metadata/recent records.
  await page.evaluate(() => {
    Object.keys(localStorage).filter(k => k.startsWith('fic_pos_123_') || k.startsWith('fic_anchor_123_')).forEach(k => localStorage.removeItem(k));
    dispatchEvent(new Event('pageshow'));
  });
  assert.equal(await page.locator('#m3-home-resume').count(), 0);
  await page.reload({ waitUntil:'domcontentloaded' }); await page.waitForTimeout(350);
  assert.equal(await page.locator('#m3-home-resume').count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('fic_anchor_sentinel')), 'untouched');
  assert.deepEqual(errors, []);
}

async function verifyIconFeedback(page, target) {
  await page.bringToFront();
  await page.waitForFunction(()=>document.hasFocus());
  // Hit-test the control, then hold a touch pointer through the real DOM pipeline.
  // Real tap/click navigation is checked by the caller; releasing off the control
  // lets this check inspect feedback without invoking its action.
  await target.scrollIntoViewIfNeeded();await page.mouse.move(5,80);await page.mouse.up();
  const state=()=>target.evaluate(n=>{const css=getComputedStyle(n),svg=n.closest('.m3-nav-slot')?.querySelector(':scope>.m3-nav-placeholder svg') || n.querySelector('svg');return {background:css.backgroundColor,shadow:css.boxShadow,transform:css.transform,icon:svg?getComputedStyle(svg).fill:css.color,active:n.hasAttribute('data-m3-icon-pressed')};});
  const before=await state();const box=await target.boundingBox();assert(box);
  const hit=await target.evaluate((n,box)=>{const node=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);return {reachable:node===n||n.contains(node),hit:node?.outerHTML?.slice(0,500)};},box);
  assert(hit.reachable,JSON.stringify(hit));
  const touch={pointerId:91,pointerType:'touch',isPrimary:true,button:0,buttons:1,clientX:box.x+box.width/2,clientY:box.y+box.height/2};
  await target.dispatchEvent('pointerdown',touch);
  try {
    await page.waitForTimeout(180);const pressed=await state();assert.equal(pressed.active,true,await target.evaluate(n=>JSON.stringify({target:n.outerHTML,focused:document.hasFocus(),hit:document.elementFromPoint(n.getBoundingClientRect().x+n.getBoundingClientRect().width/2,n.getBoundingClientRect().y+n.getBoundingClientRect().height/2)?.outerHTML})));
    assert.equal(pressed.background,before.background);assert.equal(pressed.shadow,before.shadow);
    assert.equal(pressed.transform,before.transform);assert.notEqual(pressed.icon,before.icon);
  } finally {await page.dispatchEvent('body','pointerup',{...touch,buttons:0,clientX:5,clientY:80});}
  await target.focus();await page.waitForTimeout(180);const released=await state();
  assert.equal(released.active,false);assert.equal(released.background,before.background);assert.equal(released.icon,before.icon);
}
async function verifyNavigationTextAlignment(page) {
  const problems=await page.evaluate(()=>{
    const errors=[], center=r=>r.x+r.width/2;
    for(const link of document.querySelectorAll('#m3-bottom-nav a')) {
      const label=link.querySelector('.m3-nav-label'), icon=link.querySelector('svg'), box=label.getBoundingClientRect();
      const range=document.createRange();range.selectNodeContents(label);const text=range.getBoundingClientRect();
      if(!text.width)continue;
      if(text.width<=box.width+0.5) {if(Math.abs(center(text)-center(icon.getBoundingClientRect()))>1.5)errors.push('Bottom text is off center: '+label.textContent);}
      else if(Math.abs(text.x-box.x)>1.5 || getComputedStyle(label).textOverflow!=='ellipsis')errors.push('Long name loses its beginning');
      if(box.x<link.getBoundingClientRect().x || box.right>link.getBoundingClientRect().right+0.5)errors.push('Bottom label escapes its button');
    }
    const title=document.querySelector('.m3-sections-title').getBoundingClientRect(), arrow=document.querySelector('.m3-sections-chevron').getBoundingClientRect();
    if(Math.abs(arrow.x-title.right-8)>1)errors.push('Section arrow is detached from its title');
    for(const chip of document.querySelectorAll('#m3-chips-row a')) {
      const box=chip.getBoundingClientRect();if(!box.width)continue;
      const range=document.createRange();range.selectNodeContents(chip);const text=range.getBoundingClientRect();
      if(Math.abs(center(text)-center(box))>1.5 || Math.abs(text.y+text.height/2-box.y-box.height/2)>3)errors.push('Section text is off center: '+chip.textContent);
    }
    return errors;
  });
  assert.deepEqual(problems,[]);
}
async function verifyPresentationLifecycle({ page, errors }) {
  const rail = () => page.locator('section.home-promo > div').first();
  const display = () => rail().evaluate(n => getComputedStyle(n).display);
  const settle = () => page.waitForTimeout(100);
  await page.evaluate(() => {
    const css=document.createElement('style'); css.id='late-native-layout';
    css.textContent='.home-promo .fanfic-promo-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))}'; document.head.append(css);
  });
  await settle(); assert.equal(await display(), 'flex', 'Late native CSS must not restore the grid');
  await rail().evaluate(n => n.removeAttribute('data-m3-rail'));
  assert.equal(await display(), 'flex', 'Known native markup must work without a transient JS marker');
  await settle(); assert.equal(await rail().getAttribute('data-m3-rail'), 'true');
  await page.evaluate(() => document.getElementById('ficbook-home-cleanup').remove());
  await settle(); assert.equal(await page.locator('#ficbook-home-cleanup').count(), 1); assert.equal(await display(), 'flex');
  await rail().evaluate(n => {
    n.querySelector('img').replaceWith(document.createElement('span'));
    const control=document.createElement('span');control.hidden=true;control.id='native-grid-control';n.append(control);
  });
  await settle(); assert.equal(await display(), 'flex'); assert.equal(await page.locator('#native-grid-control').count(), 1);
  const nativeLink=await rail().locator('a').first().getAttribute('href');
  await rail().locator('a').first().evaluate(n=>n.addEventListener('click',event=>event.preventDefault()));
  await rail().locator('a').first().click(); assert.equal(await page.evaluate(()=>promoClicks), 1);
  assert.equal(await rail().locator('a').first().getAttribute('href'),nativeLink);
  await rail().evaluate(n=>{n.querySelector('#native-grid-control').remove();n.className='renamed-promo-grid';n.removeAttribute('data-m3-rail');});
  await settle(); assert.equal(await display(), 'flex', 'Semantic fallback must survive removed markers and renamed classes');
  await page.evaluate(() => {
    const card=document.querySelector('article'); card.querySelector('[data-m3-card="toggle"]').click();
    card.removeAttribute('data-m3-compact');card.removeAttribute('data-m3-expanded');
    card.querySelectorAll('[data-m3-card]').forEach(n=>n.removeAttribute('data-m3-card'));
  });
  await settle(); assert.equal(await page.locator('article').first().getAttribute('data-m3-expanded'),'true');
  assert.equal(await page.locator('article').first().locator('[data-m3-card="toggle"]').count(),1);
  await page.evaluate(() => document.querySelector('main').append(document.querySelector('article').cloneNode(true)));
  await settle(); assert.equal(await page.locator('article[data-m3-compact]').count(),2);
  for(const card of await page.locator('article').all()) assert.equal(await card.locator('[data-m3-card="toggle"]').count(),1);
  assert(await page.locator('article [data-m3-card="description"]').evaluateAll(ns=>new Set(ns.map(n=>n.id)).size===ns.length));
  const clone=page.locator('article').last();
  await clone.getByRole('button',{name:'Подробнее',exact:true}).click();
  await clone.locator('.tag-spoiler').click(); assert.equal(await page.evaluate(()=>location.pathname),'/');
  assert(!await clone.locator('.tag-spoiler').evaluate(n=>n.classList.contains('m3-spoiler-hidden')));
  await clone.locator('.tag-spoiler').evaluate(n=>n.classList.add('hidden'));
  await settle();
  assert(await clone.locator('.tag-spoiler').evaluate(n=>n.classList.contains('m3-spoiler-hidden')&&!n.classList.contains('hidden')));
  await clone.locator('.tag-spoiler').click(); assert.equal(await page.evaluate(()=>location.pathname),'/');
  await clone.getByRole('button',{name:'Свернуть',exact:true}).click();
  await clone.getByRole('button',{name:'Подробнее',exact:true}).click();
  await page.evaluate(()=>document.querySelector('#m3-home-resume .m3-resume-rail').replaceChildren());
  await settle(); assert.equal(await page.locator('.m3-resume-card').count(),1);
  await page.evaluate(()=>document.querySelector('#m3-home-resume').replaceChildren());
  await settle(); assert.equal(await page.locator('#m3-home-resume .m3-home-heading').count(),1);
  await page.evaluate(()=>document.querySelector('.m3-resume-card').replaceWith(document.querySelector('.m3-resume-card').cloneNode(true)));
  await settle();
  await page.locator('.m3-resume-card').evaluate(n=>n.addEventListener('click',event=>event.preventDefault()));
  await page.locator('.m3-resume-card').click();
  assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('fic_navigation_v2')).partId),'2');
  await page.evaluate(()=>document.querySelector('#m3-home-resume').remove());
  await settle(); assert.equal(await page.locator('#m3-home-resume').count(),1);
  await page.evaluate(()=>{
    document.querySelector('[data-m3-rail]').removeAttribute('data-m3-rail');
    document.querySelector('article').removeAttribute('data-m3-compact');
    dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  assert.equal(await display(),'flex'); assert.equal(await page.locator('article[data-m3-compact]').count(),2);
  const promo=homePromo();
  await page.evaluate(()=>document.querySelector('section.home-promo').innerHTML='<div class="fanfic-promo-grid"></div>');
  await settle();
  await rail().evaluate(n=>n.innerHTML='<a class="fanfic-promo-item" href="/readfic/123?from_promo=1"><h4>Without cover</h4></a>');
  await settle(); assert.equal(await display(),'flex');
  await page.evaluate(html=>document.querySelector('section.home-promo').outerHTML=html,promo);
  await settle(); assert.equal(await display(),'flex');
  await page.evaluate(()=>document.querySelector('section.home-promo').classList.add('fanfic-promo-carousel'));
  await settle(); assert.equal(await rail().getAttribute('data-m3-rail'),null);
  assert.equal(await display(),'grid','Native carousels must not retain the app rail layout');
  await page.evaluate(()=>document.querySelector('section.home-promo').classList.remove('fanfic-promo-carousel'));
  await settle(); assert.equal(await display(),'flex');
  assert.equal(await page.locator('#ficbook-home-cleanup').count(),1);
  assert.equal(await page.evaluate(()=>window.__observerStopped),false);
  assert.deepEqual(errors, []);
}

async function verifyRequestsDisclosure({ page, errors }) {
  const initialPath=new URL(page.url()).pathname;
  const card=()=>page.locator('[data-m3-request-card]').first();
  assert.equal(await card().count(),1);
  const links=await card().locator('a').evaluateAll(ns=>ns.map(n=>n.getAttribute('href')));
  await card().locator('button:not([data-m3-owned])').evaluate(n=>window.originalRequestButton=n);
  assert.equal(await card().locator('[data-m3-request="detail"]').first().isVisible(),false);
  assert.equal(await card().locator('[data-m3-request="pairings"]').isVisible(),true);
  assert.equal(await card().locator('.tag-spoiler').isVisible(),true);
  const shortHeight=await card().locator('[data-m3-request="description"]').evaluate(n=>n.clientHeight);
  await card().getByRole('button',{name:'Нравится',exact:true}).click();
  assert.equal(await page.evaluate(()=>requestLikes),1);
  await card().getByRole('button',{name:'Подробнее',exact:true}).click();
  assert(await card().locator('[data-m3-request="description"]').evaluate(n=>n.clientHeight)>shortHeight);
  await card().locator('.tag-spoiler').click(); assert.equal(new URL(page.url()).pathname,initialPath);
  await card().getByRole('button',{name:'Свернуть',exact:true}).click();
  assert.deepEqual(await card().locator('a').evaluateAll(ns=>ns.map(n=>n.getAttribute('href'))),links);
  assert.equal(await card().locator('button:not([data-m3-owned])').evaluate(n=>n===window.originalRequestButton),true);
  await card().locator('[data-m3-request="description"] a').focus();
  assert.equal(await card().getAttribute('data-m3-request-expanded'),'true');
  await page.evaluate(()=>{
    const n=document.querySelector('[data-m3-request-card]');
    n.removeAttribute('data-m3-request-expanded'); n.querySelectorAll('[data-m3-request]').forEach(x=>x.removeAttribute('data-m3-request'));
  });
  await page.waitForTimeout(100); assert.equal(await card().getAttribute('data-m3-request-expanded'),'true');
  await card().locator('h3 a').evaluate(n=>n.href='/requests/888?different_tracking=1');
  await page.waitForTimeout(100); assert.equal(await card().getAttribute('data-m3-request-expanded'),'true');
  assert.equal(await card().locator('[data-m3-request="toggle"]').count(),1);
  await page.evaluate(html=>document.querySelector('[data-m3-request-card]').outerHTML=html,requestCard({renamed:true}));
  await page.waitForTimeout(100); assert.equal(await card().count(),1);
  for(const width of [320,480]) {
    await page.setViewportSize({width,height:844});
    await page.evaluate(()=>document.documentElement.style.setProperty('--m3-font-scale','1.5'));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.evaluate(()=>{
    const n=document.querySelector('[data-m3-request-card]'); document.querySelector('main section').append(n.cloneNode(true));
  });
  await page.waitForTimeout(100); assert.equal(await page.locator('[data-m3-request-card]').count(),2);
  for(const n of await page.locator('[data-m3-request-card]').all()) assert.equal(await n.locator('[data-m3-request="toggle"]').count(),1);
  await page.locator('[data-m3-request-card]').first().locator('h3 a').evaluate(n=>n.href='/requests/999');
  await page.waitForTimeout(100); assert.equal(await card().getAttribute('data-m3-request-expanded'),'false');
  await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  assert.equal(await page.locator('[data-m3-request-card]').count(),2);
  assert.equal(await page.evaluate(()=>window.__observerStopped),false);
  assert.deepEqual(errors,[]);
}

async function verifyScanMetadata({ page, errors }) {
  const work=page.locator('article[data-m3-compact]').first(), request=page.locator('[data-m3-request-card]').first();
  for(const width of [320,390,480]) {
    await page.setViewportSize({width,height:844});
    await page.evaluate(()=>document.documentElement.style.setProperty('--m3-font-scale','1.5'));
    for(const [card,attr,state] of [[work,'data-m3-card','data-m3-expanded'],[request,'data-m3-request','data-m3-request-expanded']]) {
      assert.equal(await card.getAttribute(state),'false');
      const metadataPositions=()=>card.evaluate((n,attribute)=>{
        const root=n.getBoundingClientRect();
        return [n.querySelector('['+attribute+'="fandom"]'),...n.querySelectorAll('['+attribute+'="pairings"]'),n.querySelector('['+attribute+'="tags"]')].map(x=>{
          const r=x.getBoundingClientRect();return {top:r.top-root.top,bottom:r.bottom-root.top,width:r.width};
        });
      },attr);
      const essentialBefore=await metadataPositions();
      assert(essentialBefore[0].bottom<=essentialBefore[1].top+1,'Fandoms must precede pairings');
      if(attr==='data-m3-card') {
        assert(await card.evaluate(n=>{
          const fandom=n.querySelector('[data-m3-card="fandom"]').getBoundingClientRect(),layout=n.querySelector('[data-m3-card="layout"]').getBoundingClientRect();
          const header=['cover','title','author','badges'].map(role=>n.querySelector('[data-m3-card="'+role+'"]')?.getBoundingClientRect().bottom||0);
          return fandom.top>=Math.max(...header)-1&&Math.abs(fandom.width-layout.width)<1;
        }),'Fandoms must occupy the full width below the entire cover/header');
      }
      for(const pair of await card.locator('['+attr+'="pairings"]').all()) assert.equal(await pair.isVisible(),true);
      const tags=card.locator('['+attr+'="tags"]'); assert.equal(await tags.locator('a.tag').count(),25);
      assert(await tags.evaluate(n=>[...n.querySelectorAll('a.tag')].every(a=>{
        const r=a.getBoundingClientRect(),box=n.getBoundingClientRect();return r.width>0&&r.height>0&&r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1;
      })),'Every tag must be visible and fit inside its wrapping container');
      const boxes=await card.evaluate((n,attribute)=>[n.querySelector('['+attribute+'="pairings"]'),n.querySelector('['+attribute+'="tags"]'),n.querySelector('['+attribute+'="description"]')].map(x=>({top:x.getBoundingClientRect().top,bottom:x.getBoundingClientRect().bottom})),attr);
      assert(boxes[0].bottom<=boxes[1].top+1&&boxes[1].bottom<=boxes[2].top+1,'Metadata must precede the short description without overlapping');
      assert(await card.locator('['+attr+'="pairings"]').evaluateAll(ns=>ns.every((n,i)=>i===0||ns[i-1].getBoundingClientRect().bottom<=n.getBoundingClientRect().top+1)));
      assert.equal(await card.locator('['+attr+'="detail"]').first().isVisible(),false);
      const before=await card.locator('a').evaluateAll(ns=>ns.map(n=>n.getAttribute('href')));
      await card.locator('.tag-spoiler').click(); assert.equal(new URL(page.url()).pathname,'/');
      assert.equal(await card.getAttribute(state),'false','Revealing a spoiler must not expand the card');
      await card.getByRole('button',{name:'Подробнее',exact:true}).click();
      assert.equal(await card.locator('['+attr+'="detail"]').first().isVisible(),true);
      const essentialAfter=await metadataPositions();
      assert(essentialBefore.every((r,i)=>Math.abs(r.top-essentialAfter[i].top)<1&&Math.abs(r.width-essentialAfter[i].width)<1),'Expanding must keep the main metadata block in place');
      assert(await card.evaluate((n,attribute)=>{
        const button=n.querySelector('['+attribute+'="toggle"]').getBoundingClientRect();
        return [...n.querySelectorAll('['+attribute+'="detail"]')].every(x=>x.getBoundingClientRect().bottom<=button.top+1);
      },attr),'The collapse button must follow the expanded details');
      await card.getByRole('button',{name:'Свернуть',exact:true}).click();
      assert.deepEqual(await card.locator('a').evaluateAll(ns=>ns.map(n=>n.getAttribute('href'))),before);
      // Restore only the tag's original concealment for the next viewport check.
      await card.locator('.tag-spoiler').evaluate(n=>n.classList.add('m3-spoiler-hidden'));
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await work.locator('[data-m3-card="fandom"]').evaluate(n=>{window.savedScanFandom=n;n.remove();});
  await page.waitForTimeout(100);
  assert(await work.evaluate(n=>n.querySelector('[data-m3-card="pairings"]').getBoundingClientRect().top>=n.querySelector('[data-m3-card="cover"]').getBoundingClientRect().bottom));
  await work.locator('[data-m3-card="flat"]').first().evaluate(n=>n.append(window.savedScanFandom));
  await page.waitForTimeout(100);
  assert(await work.evaluate(n=>n.querySelector('[data-m3-card="fandom"]').getBoundingClientRect().bottom<=n.querySelector('[data-m3-card="pairings"]').getBoundingClientRect().top));
  await work.locator('[data-m3-card="tags"]').evaluate(n=>n.className='updated-tags-layout');
  await work.locator('[data-m3-card="detail"]').first().evaluate(n=>n.querySelector('dt').textContent='Персонажи:');
  await page.waitForTimeout(100);
  assert.equal(await work.locator('[data-m3-card="pairings"]').count(),3);
  assert.equal(await work.locator('[data-m3-card="tags"] a.tag').count(),25);
  assert.equal(await work.locator('[data-m3-card="metadata"]').isVisible(),true,'Unknown fields must remain visible');
  await work.locator('[data-m3-card="pairings"]').first().locator('a').focus();
  assert.equal(await work.getAttribute('data-m3-expanded'),'false');
  await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  assert.equal(await work.locator('[data-m3-card="tags"] a.tag').count(),25);
  assert.equal(await request.locator('[data-m3-request="tags"] a.tag').count(),25);
  assert.equal(await page.evaluate(()=>window.__observerStopped),false); assert.deepEqual(errors,[]);
}

function themeChallenge() {
  return '<style>html,body{background:#FAF5EA;color:#3a3a3a;font:16px sans-serif}.error-box{background:#f6ecda;padding:10px}.cf-turnstile iframe{width:300px;height:90px;border:0}</style>'+
    '<h1 id="challenge">Проверка безопасности</h1><div class="error-box">Подтвердите доступ к сайту</div>'+
    '<div id="new-widget" class="cf-turnstile" data-sitekey="test-key" data-theme="light"></div>'+
    '<div id="active-widget" class="cf-turnstile" data-theme="auto"><iframe title="Verification" src="https://challenges.cloudflare.com/test-widget" style="color-scheme:light!important"></iframe><input type="hidden" name="cf-turnstile-response" value="kept-response"></div>'+
    '<script>window.addEventListener("message",e=>{if(e.data&&e.data.themeTestChecked)window.themeTestChecked=true;});</script>';
}
async function themeWidgetResponse(route,url) {
  if(url.hostname!=='challenges.cloudflare.com') return false;
  await route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><style>:root{color-scheme:light dark}body{background:white;color:black}@media(prefers-color-scheme:dark){body{background:#232323;color:#E0E0E0}}</style></head><body><label><input id="confirm" type="checkbox" onchange="parent.postMessage({themeTestChecked:true},\'*\')">Я человек</label></body></html>'});
  return true;
}
async function verifyForcedTheme({page,errors,requests}) {
  const check=async()=>{
    const colors=await page.evaluate(()=>({bg:getComputedStyle(document.body).backgroundColor,panel:getComputedStyle(document.querySelector('.error-box')).backgroundColor,text:getComputedStyle(document.body).color,scheme:getComputedStyle(document.documentElement).colorScheme,dark:document.body.classList.contains('dark-theme')}));
    assert.equal(colors.bg,'rgb(20, 20, 20)'); assert.equal(colors.panel,'rgb(35, 35, 35)');
    assert.equal(colors.text,'rgb(224, 224, 224)'); assert(colors.scheme.includes('dark')&&!colors.scheme.includes('light'));assert(colors.dark);
    assert.equal(await page.locator('#challenge').isVisible(),true);
    assert.equal(await page.locator('iframe[title="Verification"]').isVisible(),true);
    assert.equal(await page.locator('#new-widget').getAttribute('data-theme'),'dark');
    assert.equal(await page.locator('#active-widget').getAttribute('data-theme'),'auto');
    assert.equal(await page.locator('[name="cf-turnstile-response"]').inputValue(),'kept-response');
  };
  await check();
  const frame=page.frameLocator('iframe[title="Verification"]');
  assert.equal(await frame.locator('body').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(35, 35, 35)','Embedded auto-theme must inherit dark color scheme');
  await frame.locator('#confirm').check(); assert.equal(await page.evaluate(()=>window.themeTestChecked),true);
  const frameLoads=requests.filter(r=>r.type==='document'&&r.path==='/test-widget').length;
  await page.evaluate(()=>{
    window.savedThemeFrame=document.querySelector('iframe');
    document.documentElement.className='light-theme';document.documentElement.removeAttribute('data-ficbook-theme');
    document.documentElement.style.setProperty('color-scheme','light','important');
    document.body.className='light-theme';document.body.style.setProperty('background-color','white','important');
    document.body.style.setProperty('color','black','important');
    try{localStorage.setItem('darkTheme','0');}catch{}
    document.getElementById('ficbook-forced-dark-theme').remove();
  });
  await page.waitForTimeout(100); await check();
  assert.equal(await page.evaluate(()=>savedThemeFrame===document.querySelector('iframe')),true);
  assert.equal(await frame.locator('#confirm').isChecked(),true);
  assert.equal(requests.filter(r=>r.type==='document'&&r.path==='/test-widget').length,frameLoads);
  await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await check();
  assert.equal(await page.locator('#ficbook-forced-dark-theme').count(),1);
  assert.equal(await page.evaluate(()=>window.__observerStopped),false);assert.deepEqual(errors,[]);
}

module.exports = { selectBrowserCases, environment, chapter, workCard, homeBody, listCard, homePromo, requestCard, documentHtml, scrollToFraction, nextViaUI, verifyHomeResumeRoundTrip, verifyPresentationLifecycle, verifyIconFeedback, verifyNavigationTextAlignment, verifyRequestsDisclosure, verifyScanMetadata, themeChallenge, themeWidgetResponse, verifyForcedTheme };
