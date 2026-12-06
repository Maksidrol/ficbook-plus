const test = require('node:test');
const assert = require('node:assert/strict');
const dep = require('./dependencies.cjs');
const { firefox, chromium } = dep('playwright');
const { environment, chapter, workCard, scrollToFraction, nextViaUI, homeBody, listCard, homePromo, requestCard, verifyHomeResumeRoundTrip, verifyPresentationLifecycle, verifyRequestsDisclosure, verifyScanMetadata, themeChallenge, themeWidgetResponse, verifyForcedTheme } = require('./browser-helpers.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

for (const [engine, launch] of [
    ['Firefox', () => firefox.launch({ headless: true })],
    ['Chromium', () => chromium.launch({ headless: true, ...(process.platform === 'win32' ? { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' } : {}) })]
]) {
    test(engine + ': complete reading and UI flows', async t => {
        const browser = await launch();
        t.after(() => browser.close());
        async function scenario(name, fn, options) {
            await t.test(name, async tt => {
                const e = await environment(browser, options);
                tt.after(() => e.context.close());
                await fn(e);
                assert.deepEqual(e.errors, [], 'Unexpected page errors');
            });
        }
        await scenario('unknown reading route keeps verification dark and interactive through theme resets',verifyForcedTheme,
            {initial:'/readfic/my-work',body:themeChallenge(),responseFor:themeWidgetResponse,boundedObservers:true,colorScheme:'dark',seed:{darkTheme:'0',ficbook_m3_settings:JSON.stringify({customBg:'#FAF5EA',customText:'#000000'})}});
        await scenario('home verification stays dark with blocked storage and preserves its iframe',verifyForcedTheme,
            {initial:'/',body:themeChallenge(),responseFor:themeWidgetResponse,boundedObservers:true,colorScheme:'dark',unavailableStorage:true});
        await scenario('forced site theme retains the reader custom palette',async({page})=>{
            await page.evaluate(()=>{__audit.settings.set('customBg','#203040');__audit.settings.set('customText','#CCDDEE');});
            await page.waitForTimeout(100);
            assert.deepEqual(await page.evaluate(()=>[getComputedStyle(document.body).backgroundColor,getComputedStyle(document.body).color]),['rgb(32, 48, 64)','rgb(204, 221, 238)']);
            assert((await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme)).includes('dark'));
        });
        await scenario('all pairing and tag metadata stays visible, wraps and precedes descriptions',verifyScanMetadata,
            {initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()+listCard({manyTags:true,longFandom:true})+'<section>'+requestCard({manyTags:true,longFandom:true})+'</section>'),boundedObservers:true});
        await scenario('request catalog cards use the same disclosure and visible metadata as home',verifyRequestsDisclosure,
            {initial:'/requests',body:homeBody().replace('<p>Home</p>','<section>'+requestCard()+'</section>'),boundedObservers:true});
        await scenario('hot request details preserve native controls and survive changed markup and cached return',verifyRequestsDisclosure,
            {initial:'/',body:homeBody().replace('<p>Home</p>','<section><h2 class="heading">Горячие заявки</h2>'+requestCard()+'</section>'),boundedObservers:true});
        await scenario('request disclosure leaves other pages and unfamiliar interactive summaries intact',async({page})=>{
            assert.equal(await page.locator('[data-m3-request-card]').count(),0);
            await page.goto('https://ficbook.net/',{waitUntil:'domcontentloaded'}); await page.waitForTimeout(200);
            assert.equal(await page.locator('[data-m3-request-card]').count(),0);
            assert.equal(await page.getByRole('button',{name:'Кнопка в описании',exact:true}).isVisible(),true);
        },{initial:'/requests/888',body:url=>homeBody().replace('<p>Home</p>','<section>'+ (url.pathname==='/'?requestCard().replace('<div class="word-break">','<div class="word-break"><button>Кнопка в описании</button>'):requestCard())+'</section>')});
        await scenario('book icons replace missing covers in home cards and reading history',async({page})=>{
            assert.equal(await page.locator('.m3-cover-placeholder svg[aria-hidden="true"]').count(),1);
            assert.equal(await page.locator('.m3-resume-cover svg[aria-hidden="true"]').count(),1);
            assert.equal(await page.locator('.m3-cover-placeholder').getAttribute('aria-label'),'Название работы');
            assert.equal(await page.locator('.m3-cover-placeholder img').count(),0);
            assert.deepEqual(await page.locator('.m3-cover-placeholder svg').evaluate(n=>[n.getBoundingClientRect().width,n.getBoundingClientRect().height]),[32,32]);
        },{initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()+listCard({cover:false})),seed:{fic_last_active_123:'2',fic_pos_123_2:'0.6'}});
        await scenario('reader work cover fallback uses the same accessible book icon',async({page})=>{
            assert.equal(await page.locator('.m3-card-cover.is-placeholder svg[aria-hidden="true"]').count(),1);
            assert.equal(await page.locator('.m3-card-cover.is-placeholder').getAttribute('aria-label'),'Обложка отсутствует');
        },{initial:'/readfic/123',body:workCard()});
        await scenario('presentation survives delayed CSS, DOM replacement, marker loss and cached page return', verifyPresentationLifecycle,
            {initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()+listCard()),seed:{fic_last_active_123:'2',fic_pos_123_2:'0.65'},boundedObservers:true});
        await scenario('compact cards retain native controls, links, cover and spoiler behavior', async ({ page }) => {
            assert.equal(await page.locator('article[data-m3-compact]').count(), 1);
            assert.equal(await page.locator('[data-m3-card="detail"]').first().isVisible(), false);
            const nativeLinks = await page.locator('article a:not([data-m3-owned])').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')));
            await page.locator('#native-menu').click(); await page.locator('#native-like').click();
            assert.deepEqual(await page.evaluate(() => [nativeMenus,nativeLikes]), [1,1]);
            await page.getByRole('button', {name:'Подробнее',exact:true}).click();
            assert.equal(await page.locator('[data-m3-card="detail"]').first().isVisible(), true);
            await page.locator('.tag-spoiler').click();
            assert(!await page.locator('.tag-spoiler').evaluate(n => n.classList.contains('m3-spoiler-hidden')));
            await page.getByRole('button', {name:'Свернуть',exact:true}).click();
            assert.deepEqual(await page.locator('article a:not([data-m3-owned])').evaluateAll(nodes => nodes.map(n => n.getAttribute('href'))), nativeLinks);
            assert.equal(await page.locator('#native-hide').textContent(), 'Native Vue sibling');
            const dimensions = await page.locator('[data-m3-card="cover"]').evaluate(n => [n.clientWidth,n.clientHeight]);
            assert.deepEqual(dimensions,[72,102]);
            await page.locator('[data-m3-card="cover"]').evaluate(n=>{
                n.href='/readfic/0196ed0b-bec4-75cd-b2fe-b86c627881bd?premiumVisit=1';
                n.querySelector('picture').className='fanfic-hat-cover-picture'; n.querySelector('img').alt='Название работы';
            });
            await page.waitForTimeout(100); assert.equal(await page.locator('article[data-m3-compact]').count(),1);
        }, { initial:'/fanfiction', body:homeBody().replace('<p>Home</p>',listCard()) });
        await scenario('compact cards handle renamed classes, missing covers and keyboard focus at narrow widths', async ({ page }) => {
            assert.equal(await page.locator('article[data-m3-compact]').count(),1);
            assert.equal(await page.locator('.m3-cover-placeholder').count(),1);
            await page.setViewportSize({width:320,height:700});
            await page.locator('[data-m3-card="layout"]').evaluate(n => n.style.fontSize='24px');
            await page.locator('.fanfic-description a').focus();
            assert.equal(await page.locator('article').getAttribute('data-m3-expanded'),'true');
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            await page.getByRole('button', {name:'Свернуть',exact:true}).click();
        }, {initial:'/fanfiction',body:homeBody().replace('<p>Home</p>',listCard({cover:false,renamed:true}))});
        await scenario('compact adapters survive late mounts, reused cards and unknown structure without observer loops', async ({ page }) => {
            await page.evaluate(html => document.querySelector('main').insertAdjacentHTML('beforeend',html),listCard());
            await page.waitForTimeout(150); assert.equal(await page.locator('[data-m3-card="toggle"]').count(),1);
            await page.evaluate(() => {
                window.originalMenu=document.getElementById('native-menu');
                window.originalMenu.addEventListener('click',()=>window.retainedListener=true);
                document.querySelector('.fanfic-description-text').append(' Новый текст');
            });
            await page.waitForTimeout(100); await page.locator('#native-menu').click();
            assert.equal(await page.evaluate(()=>retainedListener && originalMenu===document.getElementById('native-menu')),true);
            await page.evaluate(()=>{
                document.getElementById('native-menu').outerHTML='<button id="native-menu" onclick="window.newNativeMenu=true">Меню</button>';
                document.querySelector('.fanfic-description').id='site-assigned-id';
            });
            await page.waitForTimeout(100); await page.locator('#native-menu').click();
            assert.equal(await page.evaluate(()=>newNativeMenu),true);
            await page.evaluate(()=>document.querySelector('.fanfic-inline-title a').href='/readfic/456');
            await page.waitForTimeout(100);
            // The old cover identity is unfamiliar; fallback reveals all native content.
            assert.equal(await page.locator('article[data-m3-compact]').count(),0);
            assert.equal(await page.locator('[data-m3-card="toggle"]').count(),0);
            assert.equal(await page.locator('dl').last().isVisible(),true);
            assert.equal(await page.locator('#site-assigned-id').count(),1);
            await page.evaluate(html=>document.querySelector('article').outerHTML=html,listCard({id:'456',cover:false}));
            await page.waitForTimeout(100); assert.equal(await page.locator('[data-m3-card="toggle"]').count(),1);
            await page.evaluate(()=>document.querySelector('.fanfic-main-info').insertAdjacentHTML('beforeend','<form><input aria-label="Новое поле"></form>'));
            await page.waitForTimeout(150); assert.equal(await page.locator('article[data-m3-compact]').count(),0);
            assert.equal(await page.getByRole('textbox',{name:'Новое поле'}).isVisible(),true);
            assert.equal(await page.evaluate(()=>window.__observerStopped),false);
        }, {initial:'/fanfiction',body:homeBody(),boundedObservers:true});
        await scenario('home promo rail preserves links and tracking, scrolls horizontally and respects block preferences',async({page})=>{
            const rail=page.locator('[data-m3-rail]'); assert.equal(await rail.count(),1);
            assert.equal(await rail.locator('a').count(),3);
            assert(await rail.evaluate(n=>n.scrollWidth>n.clientWidth));
            const nativeLayout = node => {
                const card=node.getBoundingClientRect(),image=node.querySelector('img').getBoundingClientRect(),title=node.querySelector('h4').getBoundingClientRect();
                const badge=node.querySelector('.ds-label'),icon=badge.querySelector('svg').getBoundingClientRect(),badgeRect=badge.getBoundingClientRect();
                const visible=element=>{const r=element.getBoundingClientRect();return document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).some(n=>n===element||element.contains(n)) && !document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).slice(0,1).some(n=>n.tagName==='IMG');};
                return Math.abs(card.width/card.height-2/3)<0.01 && Math.abs(image.width-card.width)<1 && Math.abs(image.height-card.height)<1 &&
                    title.top>=card.top && title.bottom<=card.bottom && visible(node.querySelector('h4')) && visible(badge) &&
                    icon.left>=badgeRect.left && icon.right<=badgeRect.right+1 && icon.top>=badgeRect.top && icon.bottom<=badgeRect.bottom+1;
            };
            assert(await rail.locator('a').first().evaluate(nativeLayout),'Native covers, titles and direction icons must keep their layout and remain above the image');
            for(const width of [320,480]) {
                await page.setViewportSize({width,height:844});
                assert(await rail.locator('a').first().evaluate(nativeLayout));
            }
            await page.setViewportSize({width:390,height:844});
            const before=await rail.locator('a').evaluateAll(nodes=>nodes.map(n=>[n.getAttribute('href'),n.getAttribute('onclick')]));
            await rail.evaluate(n=>n.scrollLeft=150); assert(await rail.evaluate(n=>n.scrollLeft)>0);
            assert.equal(await page.locator('a[href="/buy-promo"]').count(),1);
            await rail.locator('a').first().evaluate(n=>n.addEventListener('click',event=>event.preventDefault()));
            await rail.locator('a').first().click(); assert.equal(await page.evaluate(()=>promoClicks),1);
            await page.evaluate(()=>document.querySelector('.fanfic-promo-grid').className='new-grid');
            await page.evaluate(()=>document.querySelector('section.home-promo h1').append('!')); await page.waitForTimeout(100);
            assert.equal(await page.locator('[data-m3-rail]').count(),1);
            assert.deepEqual(await rail.locator('a').evaluateAll(nodes=>nodes.map(n=>[n.getAttribute('href'),n.getAttribute('onclick')])),before);
            assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        },{initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()),boundedObservers:true});
        await scenario('home resume restores real chapter progress and metadata without resetting anchors',async(e)=>{
            const { page } = e;
            // Seed only once. Reapplying fixture seeds on each navigation would hide progress regressions.
            await page.evaluate(() => {
                localStorage.setItem('fic_last_active_123','2'); localStorage.setItem('fic_pos_123_2','0.65');
                localStorage.setItem('fic_anchor_sentinel','untouched'); dispatchEvent(new Event('pageshow'));
            });
            assert.equal(await page.locator('#m3-home-resume').count(),1);
            assert.equal(await page.locator('#m3-home-resume strong').textContent(),'Название работы');
            assert.equal(await page.locator('#m3-home-resume small').textContent(),'65% прочитано');
            assert.equal(await page.locator('#m3-top-bar + #m3-home-resume').count(),1);
            await page.locator('.m3-resume-card').click(); await page.waitForTimeout(600);
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'),'2');
            const pct=await page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));
            assert(Math.abs(pct-0.65)<0.025);
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_anchor_sentinel')),'untouched');
            await scrollToFraction(page,0.75);
            assert.equal(await page.evaluate(()=>FicbookCore.readReadingHistory()[0].partId),'2');
            assert(Math.abs(await page.evaluate(()=>FicbookCore.readReadingHistory()[0].pct)-0.75)<0.025);
            await verifyHomeResumeRoundTrip(e);
        },{initial:'/',body:url=>url.pathname==='/'?homeBody().replace('<p>Home</p>',homePromo()+listCard()):chapter(Number(url.pathname.split('/')[3]||1))});
        await scenario('home resume reacts to progress clearing and page return without duplicate or replaced controls',async({page})=>{
            await page.evaluate(()=>{window.savedResume=document.querySelector('.m3-resume-card');localStorage.setItem('fic_pos_123_2','0.8');window.dispatchEvent(new Event('pageshow'));});
            assert.equal(await page.locator('#m3-home-resume small').textContent(),'80% прочитано');
            assert.equal(await page.evaluate(()=>savedResume===document.querySelector('.m3-resume-card')),true);
            await page.evaluate(()=>{localStorage.removeItem('fic_pos_123_2');window.dispatchEvent(new StorageEvent('storage'));});
            assert.equal(await page.locator('#m3-home-resume').count(),0);
            await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
            assert.equal(await page.locator('#m3-home-resume').count(),0);
            assert.equal(await page.locator('section.home-promo').isVisible(),false);
        },{initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()),seed:{fic_last_active_123:'2',fic_pos_123_2:'0.6',fb_hide_promo:'1'}});
        await scenario('home adaptations tolerate blocked storage and leave unfamiliar cards intact',async({page})=>{
            assert.equal(await page.locator('#m3-home-resume').count(),0);
            assert.equal(await page.locator('article[data-m3-compact]').count(),0);
            assert.equal(await page.locator('article input').isVisible(),true);
        },{initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()+'<article><h3><a href="/readfic/123">Unknown</a></h3><input></article>'),unavailableStorage:true});
        await scenario('legacy root resume enters single-part reader with saved progress',async({page})=>{
            await page.locator('.m3-resume-card').click(); await page.waitForTimeout(600);
            assert.equal(await page.locator('#clean-reader-container').count(),1);
            const pct=await page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));
            assert(Math.abs(pct-0.7)<0.025);
        },{initial:'/',body:url=>url.pathname==='/'?homeBody().replace('<p>Home</p>',homePromo()):chapter(1,{navigation:false}).replace('<section class="chapter-info"><h1 class="heading">Audit work</h1></section>',''),seed:{fic_furthest_read_123:JSON.stringify({partId:'root',pct:0.7}),fic_pos_123_root:'0.7'}});
        await scenario('legacy resume enriches metadata with bounded requests while retaining links and progress',async({page,requests})=>{
            assert.equal(await page.locator('#m3-home-resume strong').first().textContent(),'Полученное название');
            const before=await page.locator('.m3-resume-card').count();
            await page.evaluate(()=>{window.savedResume=document.querySelector('.m3-resume-card');window.dispatchEvent(new Event('pageshow'));});
            await page.waitForTimeout(200);
            assert.equal(await page.locator('.m3-resume-card').count(),before);
            assert.equal(await page.evaluate(()=>savedResume===document.querySelector('.m3-resume-card')),true);
            assert.equal(requests.filter(r=>r.type==='fetch').length,3);
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_123_2')),'0.6');
        },{initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()),seed:{fic_last_active_123:'2',fic_pos_123_2:'0.6',fic_last_active_456:'1',fic_pos_456_1:'0.2',fic_last_active_789:'1',fic_pos_789_1:'0.1',fic_last_active_1000:'1',fic_pos_1000_1:'0.3'},responseFor:async(route,url,request)=>{
            if(request.resourceType()!=='fetch')return false;
            await route.fulfill({contentType:'text/html',body:'<section class="fanfic-hat"><h1>Полученное название</h1><div class="fanfic-hat-cover"><img src="/cover.jpg"></div></section>'});return true;
        }});
        await scenario('failed legacy metadata request keeps resumable progress and does not retry repeatedly',async({page,requests})=>{
            assert.equal(await page.locator('#m3-home-resume strong').textContent(),'Сохранённая работа');
            for(let i=0;i<3;i++)await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
            await page.waitForTimeout(150);
            assert.equal(requests.filter(r=>r.type==='fetch').length,1);
            assert.equal(await page.locator('#m3-home-resume small').textContent(),'60% прочитано');
        },{initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()),seed:{fic_last_active_123:'2',fic_pos_123_2:'0.6'},responseFor:async(route,url,request)=>{if(request.resourceType()!=='fetch')return false;await route.abort('failed');return true;}});
        await scenario('normal start and chapter UI remain functional', async ({ page }) => {
            assert.equal(await page.locator('#clean-reader-container').count(), 1);
            assert.equal(await page.locator('#m3-fab').count(), 1);
            await nextViaUI(page);
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'), '2');
            await page.locator('#m3-fab').click();
            assert((await page.locator('.next-btn').getAttribute('href')).endsWith('/3'));
        });
        await scenario('Back preserves both destination and outgoing progress; Forward works', async ({ page }) => {
            await nextViaUI(page); await scrollToFraction(page, 0.6);
            await nextViaUI(page); await scrollToFraction(page, 0.3);
            await page.evaluate(() => history.back()); await page.waitForTimeout(500);
            const state = await page.evaluate(() => ({ two: Number(localStorage.getItem('fic_pos_123_2')), three: Number(localStorage.getItem('fic_pos_123_3')), fraction: scrollY / (document.documentElement.scrollHeight - innerHeight) }));
            assert(Math.abs(state.two - 0.6) < 0.02); assert(Math.abs(state.three - 0.3) < 0.02); assert(Math.abs(state.fraction - 0.6) < 0.02);
            await page.evaluate(() => history.forward()); await page.waitForTimeout(500);
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'), '3');
        });
        await t.test('rapid Back aborts old fetch and never mounts wrong target', async tt => {
            let slow = false;
            const e = await environment(browser, { responseFor: async (route, url, request) => {
                if (slow && request.resourceType() === 'fetch' && url.pathname.split('/')[3]) {
                    await delay(url.pathname.endsWith('/2') ? 200 : 650);
                    if (!request.failure()) await route.fulfill({ contentType: 'text/html', body: chapter(Number(url.pathname.split('/')[3])) });
                    return true;
                }
                return false;
            } });
            tt.after(() => e.context.close());
            await nextViaUI(e.page); await nextViaUI(e.page); slow = true;
            await e.page.evaluate(() => history.back()); await e.page.waitForTimeout(40); await e.page.evaluate(() => history.back());
            await e.page.waitForTimeout(250);
            assert.equal(await e.page.locator('#content').getAttribute('data-audit-part'), '3');
            await e.page.waitForTimeout(700);
            assert.equal(await e.page.locator('#content').getAttribute('data-audit-part'), '1');
            assert.equal(await e.page.evaluate(() => __audit.activePart), '1');
            assert.equal(await e.page.evaluate(() => __audit.isNavigating), false);
        });
        await t.test('failed history fetch reloads and restores saved position', async tt => {
            let fail = false;
            const e = await environment(browser, { responseFor: async (route, url, request) => {
                if (fail && request.resourceType() === 'fetch' && url.pathname.endsWith('/1')) { fail = false; await route.abort('failed'); return true; }
                return false;
            } });
            tt.after(() => e.context.close());
            await scrollToFraction(e.page, 0.6); await nextViaUI(e.page); fail = true;
            await e.page.evaluate(() => history.back()); await e.page.waitForTimeout(900);
            const state = await e.page.evaluate(() => ({ saved: Number(localStorage.getItem('fic_pos_123_1')), pct: scrollY / (document.documentElement.scrollHeight - innerHeight) }));
            assert(Math.abs(state.saved - 0.6) < 0.02); assert(Math.abs(state.pct - 0.6) < 0.02);
        });
        await scenario('mode dropdown and typography preserve a reading anchor', async ({ page }) => {
            await scrollToFraction(page, 0.6);
            await page.locator('#m3-fab').click();
            await page.getByRole('button', { name: 'Режим чтения', exact: true }).click();
            await page.getByRole('menuitem', { name: 'По страницам', exact: true }).click(); await page.waitForTimeout(300);
            const metrics = await page.evaluate(() => __audit.getPaginationMetrics(document.getElementById('content')));
            assert(metrics.curPage > 1, 'Mode switch must not return to first page');
            await page.getByRole('button', { name: 'Режим чтения', exact: true }).click();
            await page.getByRole('menuitem', { name: 'Прокрутка', exact: true }).click(); await page.waitForTimeout(300);
            const pct = await page.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight));
            assert(pct > 0.55 && pct < 0.65, 'Round trip should stay within one page of the original text');
            await page.getByRole('button', { name: 'Увеличить шрифт', exact: true }).click(); await page.waitForTimeout(350);
            const changed = await page.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight));
            assert(Math.abs(changed - pct) < 0.025);
        });
        await scenario('furthest-read does not move backwards on previous chapter', async ({ page }) => {
            await nextViaUI(page); await nextViaUI(page); await scrollToFraction(page, 0.8);
            const before = await page.evaluate(() => JSON.parse(localStorage.getItem('fic_furthest_read_123')));
            await page.evaluate(() => history.back()); await page.waitForTimeout(350); await scrollToFraction(page, 0.2);
            const after = await page.evaluate(() => JSON.parse(localStorage.getItem('fic_furthest_read_123')));
            assert.equal(before.partId, '3'); assert.equal(after.partId, '3'); assert.equal(after.pct, before.pct);
        });
        await scenario('visible return does not reload or lose UI listeners', async ({ page, requests }) => {
            const before = requests.filter(request => request.type === 'document').length;
            await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
            await page.waitForTimeout(250);
            assert.equal(requests.filter(request => request.type === 'document').length, before);
            await page.locator('#m3-fab').click(); assert.equal(await page.locator('.m3-bottom-sheet.open').count(), 1);
        });
        await scenario('unknown root retains original challenge/error page and iframe', async ({ page }) => {
            assert.equal(await page.locator('#m3-book-card-root').count(), 0);
            assert.equal(await page.locator('#ficbook-m3-reader-styles').count(), 0);
            assert.equal(await page.locator('#challenge').isVisible(), true);
        }, { initial: '/readfic/my-work', body: '<h1 id="challenge">Verify you are human</h1><iframe title="Verification"></iframe>' });
        await scenario('legacy single-part resume opens reader and restores requested position', async ({ page }) => {
            await page.locator('.m3-resume-banner-action').click(); await page.waitForTimeout(550);
            assert.equal(await page.locator('#clean-reader-container').count(), 1);
            const pct = await page.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight));
            assert(Math.abs(pct - 0.8) < 0.025);
        }, { initial: '/readfic/123', body: chapter(1, { navigation: false }).replace('<section class="chapter-info"><h1 class="heading">Audit work</h1></section>', ''), seed: { fic_furthest_read_123: JSON.stringify({ partId: 'root', pct: 0.8 }), fic_pos_123_root: '0.6' } });
        await scenario('section disclosure keeps all links and expands below a compact header', async ({ page }) => {
            const toggle = page.getByRole('button', { name: 'Разделы сайта', exact: true });
            assert.equal(await page.locator('.m3-sections-title').textContent(), 'Главная');
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
            assert.equal(await page.locator('#m3-chips-row').isVisible(), false);
            const height = await page.locator('#m3-top-bar').evaluate(node => node.getBoundingClientRect().height);
            assert(height <= 58);
            await page.setViewportSize({ width: 320, height: 700 });
            await toggle.click();
            assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
            const links = await page.locator('#m3-chips-row a').evaluateAll(nodes => nodes.map(n => ({ text: n.textContent, href: n.getAttribute('href') })));
            assert.deepEqual(links, [
                { text: 'Рекомендации', href: '/recommendation' }, { text: 'Фанфики', href: '/fanfiction' },
                { text: 'Авторы', href: '/authors' }, { text: 'ТОП', href: '/popular-fanfics-376846' }
            ]);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2), false);
            assert.equal(await page.locator('#m3-chips-row a').first().evaluate(node => node.scrollWidth > node.clientWidth), false);
            assert((await page.locator('#m3-top-bar').evaluate(node => node.getBoundingClientRect().height)) <= 58);
            await page.evaluate(() => document.documentElement.style.setProperty('--m3-font-scale', '2'));
            assert.equal(await page.locator('#m3-chips-row a').first().evaluate(node => node.scrollWidth > node.clientWidth), false);
            await toggle.click(); assert.equal(await page.locator('#m3-chips-row').isVisible(), false);
        }, { initial: '/', body: homeBody() });
        await scenario('compact home bars keep usable targets and visible labels without covering page end', async ({ page }) => {
            const measure = () => page.evaluate(() => {
                const top = document.getElementById('m3-top-bar'), bottom = document.getElementById('m3-bottom-nav');
                return { top: top.getBoundingClientRect().height, bottom: bottom.getBoundingClientRect().height,
                    padding: parseFloat(getComputedStyle(document.body).paddingBottom), toggle: document.getElementById('m3-sections-toggle').getBoundingClientRect().height,
                    links: [...bottom.querySelectorAll('a')].map(link => {
                        const button = link.getBoundingClientRect(), icon = link.querySelector('svg').getBoundingClientRect(), label = link.querySelector('.m3-nav-label').getBoundingClientRect();
                        return { height: button.height, icon: icon.height, fits: icon.top >= button.top && label.bottom <= button.bottom };
                    }) };
            });
            for (const scale of ['1', '2']) {
                await page.evaluate(value => document.documentElement.style.setProperty('--m3-font-scale', value), scale);
                const sizes = await measure();
                assert.equal(sizes.top, 48); assert.equal(sizes.bottom, 48); assert.equal(sizes.padding, 48);
                assert(sizes.toggle >= 44);
                assert(sizes.links.every(link => link.height >= 44 && link.icon === 20 && link.fits));
            }
            await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
            const clear = await page.evaluate(() => document.getElementById('fixture-end').getBoundingClientRect().bottom <= document.getElementById('m3-bottom-nav').getBoundingClientRect().top);
            assert(clear, 'The last content must remain above the bottom navigation');
        }, { initial: '/', body: homeBody().replace('<p>Home</p>', '<div style="height:1800px"></div><p id="fixture-end">End of content</p>') });
        await scenario('section disclosure overlays content without changing page position or height', async ({ page }) => {
            const toggle = page.getByRole('button', { name: 'Разделы сайта', exact: true });
            const metrics = () => page.evaluate(() => ({
                scroll: scrollY, scrollHeight: document.documentElement.scrollHeight,
                headerHeight: document.getElementById('m3-top-bar').getBoundingClientRect().height,
                contentTop: document.getElementById('fixture-content').getBoundingClientRect().top
            }));
            for (const y of [0, 600]) {
                await page.evaluate(value => scrollTo(0, value), y); await page.waitForTimeout(100);
                const before = await metrics();
                await toggle.click();
                assert.deepEqual(await metrics(), before, 'Opening must not move content or scroll the page');
                const visible = await page.locator('#m3-chips-row').evaluate(node => {
                    const bounds = node.getBoundingClientRect();
                    return { top: bounds.top, bottom: bounds.bottom, foreground: node.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)) };
                });
                assert(visible.top >= before.headerHeight - 1); assert(visible.bottom <= 700);
                assert(visible.foreground, 'The panel must render above the underlying content');
                assert.equal(await page.evaluate(() => FicbookCore.handleBack()), true);
                assert.deepEqual(await metrics(), before, 'Closing must keep the same position');
            }
        }, { initial: '/', body: homeBody().replace('<p>Home</p>', '<div id="fixture-content" style="height:2500px">Home</div>') });
        await scenario('section toggle stays transparent while pressed, hovered, focused and open', async ({ page }) => {
            const toggle = page.getByRole('button', { name: 'Разделы сайта', exact: true });
            const background = () => toggle.evaluate(node => ({ background: getComputedStyle(node).backgroundColor, shadow: getComputedStyle(node).boxShadow }));
            const clear = { background: 'rgba(0, 0, 0, 0)', shadow: 'none' };
            assert.deepEqual(await background(), clear);
            await toggle.hover(); assert.deepEqual(await background(), clear);
            await page.mouse.down(); assert.deepEqual(await background(), clear);
            await page.mouse.up(); assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
            assert.deepEqual(await background(), clear);
            await page.keyboard.press('Escape');
            await toggle.focus(); assert.deepEqual(await background(), clear);
        }, { initial: '/', body: homeBody() });
        await scenario('section disclosure supports keyboard, native Back and pagehide without history entries', async ({ page }) => {
            const toggle = page.getByRole('button', { name: 'Разделы сайта', exact: true });
            const initial = await page.evaluate(() => ({ path: location.pathname, history: history.length }));
            await toggle.focus(); await page.keyboard.press('ArrowDown');
            assert.equal(await page.locator('#m3-chips-row a').first().evaluate(node => node === document.activeElement), true);
            await page.keyboard.press('Escape');
            assert.equal(await toggle.evaluate(node => node === document.activeElement), true);
            await toggle.click();
            assert.equal(await page.evaluate(() => FicbookCore.handleBack()), true);
            assert.equal(await page.locator('#m3-chips-row').isVisible(), false);
            assert.equal(await page.evaluate(() => FicbookCore.handleBack()), false);
            await toggle.click(); await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
            assert.deepEqual(await page.evaluate(() => ({ path: location.pathname, history: history.length })), initial);
        }, { initial: '/', body: homeBody() });
        await scenario('section links navigate normally and show the active section after loading', async ({ page }) => {
            await page.getByRole('button', { name: 'Разделы сайта', exact: true }).click();
            await page.locator('#m3-chips-row').getByRole('link', { name: 'Фанфики', exact: true }).click();
            await page.waitForURL('**/fanfiction');
            await page.waitForTimeout(150);
            assert.equal(await page.locator('.m3-sections-title').textContent(), 'Фанфики');
            assert.equal(await page.locator('#m3-chips-row a[aria-current="page"]').getAttribute('href'), '/fanfiction');
            assert.equal(await page.locator('#m3-chips-row').isVisible(), false);
            assert.equal(await page.locator('#m3-bottom-nav').count(), 1);
        }, { initial: '/', body: homeBody() });
        await scenario('outside actions close sections without breaking native search, notifications or profile', async ({ page }) => {
            await page.evaluate(() => {
                document.getElementById('fixture-search').addEventListener('click', event => { event.stopPropagation(); window.fixtureSearchClicks = (window.fixtureSearchClicks || 0) + 1; });
                document.getElementById('fixture-notifications').addEventListener('click', () => { window.fixtureNotificationClicks = (window.fixtureNotificationClicks || 0) + 1; });
            });
            const toggle = page.getByRole('button', { name: 'Разделы сайта', exact: true });
            await toggle.click(); await page.locator('#fixture-search').click();
            assert.equal(await page.locator('#m3-chips-row').isVisible(), false);
            assert.equal(await page.evaluate(() => window.fixtureSearchClicks), 1);
            assert.equal(await page.locator('#m3-search-row #fixture-search').count(), 1);
            await toggle.click(); await page.locator('#fixture-notifications').click();
            assert.equal(await page.evaluate(() => window.fixtureNotificationClicks), 1);
            assert.equal(await page.locator('#m3-chips-row').isVisible(), false);
            await toggle.click(); await page.locator('#m3-bottom-nav a[data-tab="profile"]').click();
            assert.equal(await page.locator('#m3-chips-row').isVisible(), false);
            assert.equal(await page.locator('#m3-profile-scrim.open').count(), 1);
            assert.equal(await page.evaluate(() => FicbookCore.handleBack()), true);
            await page.waitForTimeout(200);
            assert.equal(await page.locator('#m3-profile-scrim.open').count(), 0);
        }, { initial: '/', body: homeBody().replace('<div class="site-search"></div>', '<div class="site-search"><button id="fixture-search" type="button">Поиск</button></div>').replace('<div class="d-contents"></div>', '<div class="d-contents"><button id="fixture-notifications" type="button">Уведомления</button></div>') });
        await scenario('profile Back closes sheet and restores scroll lock', async ({ page }) => {
            await page.locator('#m3-bottom-nav a[data-tab="profile"]').click();
            await page.evaluate(() => history.back()); await page.waitForTimeout(250);
            assert.equal(await page.locator('#m3-profile-scrim.open').count(), 0);
            assert.equal(await page.evaluate(() => document.body.style.overflow), '');
        }, { initial: '/', body: homeBody() });
        await scenario('native Back closes reader overlay before history navigation', async ({ page }) => {
            await nextViaUI(page); await page.locator('#m3-fab').click();
            assert.equal(await page.evaluate(() => FicbookCore.handleBack()), true);
            await page.waitForTimeout(100);
            assert.equal(await page.locator('.m3-bottom-sheet.open').count(), 0);
            assert.equal(await page.evaluate(() => location.pathname), '/readfic/123/2');
        });
        await scenario('palette repeated lifecycle keeps new dialog; Escape works in input', async ({ page }) => {
            await page.evaluate(() => __audit.openPaletteDialog());
            await page.waitForTimeout(30);
            await page.evaluate(() => { __audit.closePaletteDialog(); __audit.openPaletteDialog(); });
            await page.waitForTimeout(250); assert.equal(await page.locator('.m3-dialog-scrim.is-open').count(), 1);
            await page.locator('.m3-hex-input').first().focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(250);
            assert.equal(await page.locator('.m3-dialog-scrim').count(), 0);
        });
        await scenario('invalid stored settings still bootstrap and preserve valid fields', async ({ page }) => {
            assert.equal(await page.locator('#clean-reader-container').count(), 1);
            assert.equal(await page.evaluate(() => __audit.settings.get('fontSize')), 18);
        }, { seed: { ficbook_m3_settings: '{broken' } });
        await scenario('reader remains usable when storage writes fail', async ({ page }) => {
            await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Denied', 'QuotaExceededError'); }; });
            await scrollToFraction(page, 0.4); await nextViaUI(page);
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'), '2');
        });
        await scenario('card resume button opens the saved chapter and restores its position', async ({ page }) => {
            assert.equal(await page.locator('#m3-book-card-root').count(), 1);
            await page.getByRole('link', { name: 'Продолжить чтение', exact: true }).click(); await page.waitForTimeout(400);
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'), '2');
            const pct = await page.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight));
            assert(Math.abs(pct - 0.6) < 0.025);
            assert.equal(await page.evaluate(() => sessionStorage.getItem('fic_navigation_v2')), null);
        }, { initial: '/readfic/123', seed: { fic_pos_123_2: '0.6', fic_last_active_123: '2' } });
        await scenario('deliberate card chapter choice starts it at the beginning', async ({ page }) => {
            await page.getByRole('button', { name: 'Список глав', exact: true }).click();
            await page.locator('.m3-card-dock-chapter').nth(1).click(); await page.waitForTimeout(400);
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'), '2');
            assert((await page.evaluate(() => scrollY)) < 20);
            assert.equal(await page.evaluate(() => localStorage.getItem('fic_pos_123_3')), '0.4');
        }, { initial: '/readfic/123', seed: { fic_pos_123_2: '0.6', fic_pos_123_3: '0.4' } });
        await scenario('footnote opens, closes with Back and refreshes after chapter navigation', async ({ page }) => {
            await page.locator('a.part-footnote').click();
            assert((await page.locator('.m3-footnote-body').textContent()).includes('Note part 1'));
            assert.equal(await page.evaluate(() => FicbookCore.handleBack()), true);
            await nextViaUI(page);
            await page.locator('a.part-footnote').click();
            assert((await page.locator('.m3-footnote-body').textContent()).includes('Note part 2'));
            assert.equal(await page.evaluate(() => FicbookCore.handleBack()), true);
            assert.equal(await page.locator('.m3-footnote-dialog.open').count(), 0);
        }, { body: url => {
            const part = Number(url.pathname.split('/')[3] || 1);
            return chapter(part).replace('<p>', '<p><a class="part-footnote" href="#fn-1">[1]</a> ') +
                '<ul class="part-footnotes"><li id="fn-1"><strong>Note part ' + part + '</strong></li></ul>';
        } });
        await scenario('paged taps go forward and backward without navigating chapters', async ({ page }) => {
            await page.locator('#m3-fab').click();
            await page.getByRole('button', { name: 'Режим чтения', exact: true }).click();
            await page.getByRole('menuitem', { name: 'По страницам', exact: true }).click();
            await page.evaluate(() => FicbookCore.handleBack()); await page.waitForTimeout(250);
            await page.mouse.click(300, 400); await page.waitForTimeout(350);
            const after = await page.evaluate(() => __audit.getPaginationMetrics(document.getElementById('content')).curPage);
            assert.equal(after, 2);
            await page.mouse.click(70, 400); await page.waitForTimeout(350);
            assert.equal(await page.evaluate(() => __audit.getPaginationMetrics(document.getElementById('content')).curPage), 1);
            assert.equal(await page.evaluate(() => location.pathname), '/readfic/123/1');
        });
        await t.test('pagehide cancels an in-flight chapter fetch and pageshow restores the mounted reader', async tt => {
            const e = await environment(browser, { responseFor: async (route, url, request) => {
                if (request.resourceType() === 'fetch' && url.pathname.endsWith('/2')) {
                    await delay(250); await route.fulfill({ contentType: 'text/html', body: chapter(2) }).catch(() => {}); return true;
                }
                return false;
            } });
            tt.after(() => e.context.close());
            await scrollToFraction(e.page, 0.6);
            await e.page.evaluate(() => { void __audit.navigateToChapter('/readfic/123/2'); dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); });
            await e.page.waitForTimeout(400);
            assert.equal(await e.page.locator('#content').getAttribute('data-audit-part'), '1');
            assert.equal(await e.page.evaluate(() => __audit.isNavigating), false);
            await e.page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
            assert.equal(await e.page.locator('#m3-fab').count(), 1);
            assert.deepEqual(e.errors, []);
        });
        await scenario('profile link replaces the synthetic history entry and Back returns home', async ({ page }) => {
            await page.locator('#m3-bottom-nav a[data-tab="profile"]').click();
            const link = page.locator('#m3-profile-sheet a.m3-nav-row[href]').first();
            const target = await link.getAttribute('href');
            await link.click(); await page.waitForTimeout(300);
            assert.equal(await page.evaluate(() => location.pathname), new URL(target, 'https://ficbook.net').pathname);
            await page.evaluate(() => history.back()); await page.waitForTimeout(350);
            assert.equal(await page.evaluate(() => location.pathname), '/');
            assert.equal(await page.locator('#m3-profile-scrim.open').count(), 0);
        }, { initial: '/', body: url => url.pathname === '/' ? homeBody() : '<main>Destination</main>' });
        await scenario('blocked storage before bootstrap keeps reader, navigation and TOC usable', async ({ page }) => {
            assert.equal(await page.locator('#clean-reader-container').count(), 1);
            await nextViaUI(page);
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'), '2');
            await page.locator('#m3-fab').click(); await page.locator('.toc-btn').click(); await page.waitForTimeout(200);
            assert.equal(await page.locator('.m3-ch-item').count(), 3);
        }, { unavailableStorage: true });
        await scenario('selection mode exposes text and Back exits it before navigating', async ({ page }) => {
            await page.locator('#m3-fab').click();
            await page.getByRole('button', { name: 'Режим чтения', exact: true }).click();
            await page.getByRole('menuitem', { name: 'По страницам', exact: true }).click();
            await page.getByRole('button', { name: 'Выделить текст', exact: true }).click();
            await page.waitForTimeout(250);
            assert.equal(await page.locator('.m3-paged-touch-zones').evaluate(node => getComputedStyle(node).pointerEvents), 'none');
            assert.equal(await page.locator('#m3-text-selection-exit').isVisible(), true);
            await page.evaluate(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector('#content p')); getSelection().addRange(range); });
            assert((await page.evaluate(() => getSelection().toString())).length > 10);
            await page.evaluate(() => {
                for (const [type, y] of [['touchstart', 500], ['touchmove', 250], ['touchend', 250]]) {
                    const event = new Event(type); const touch = { clientX: 190, clientY: y };
                    Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [touch] });
                    Object.defineProperty(event, 'changedTouches', { value: [touch] }); window.dispatchEvent(event);
                }
            });
            assert.equal(await page.locator('.m3-bottom-sheet.open').count(), 0);
            assert.equal(await page.evaluate(() => FicbookCore.handleBack()), true);
            assert.equal(await page.locator('#m3-text-selection-exit').isVisible(), false);
            assert.equal(await page.evaluate(() => location.pathname), '/readfic/123/1');
        });
        await scenario('reflow cancelled by navigation cannot move the new chapter', async ({ page }) => {
            await scrollToFraction(page, 0.7);
            await page.evaluate(() => { __audit.settings.set('fontSize', 26); void __audit.navigateToChapter('/readfic/123/2'); });
            await page.waitForTimeout(650);
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'), '2');
            assert.equal(await page.evaluate(() => __audit.activePart), '2');
            assert((await page.evaluate(() => scrollY)) < 20);
        });
        await scenario('rich chapter markup is retained while executable markup is stripped', async ({ page }) => {
            await nextViaUI(page);
            const html = await page.evaluate(() => __audit.sanitizeHtml('<p><strong>Bold</strong> <em>Italic</em><a href="/readfic/123/2">Link</a><img src="https://ficbook.net/pic.png" onerror="alert(1)"><a href="java&#10;script:alert(1)">bad</a><iframe srcdoc="x"></iframe></p>'));
            assert(html.includes('<strong>Bold</strong>')); assert(html.includes('<em>Italic</em>'));
            assert(!html.includes('onerror')); assert(!html.includes('script:')); assert(!html.includes('iframe'));
        });
        await scenario('grouped counters, coauthor role and source-relative URLs parse correctly', async ({ page }) => {
            const model = await page.evaluate(() => {
                const doc = FicbookCore.parseHtml('<section class="fanfic-hat"><h1 class="heading">Work</h1><div class="coauthor"><span>Соавтор</span><a href="../writer">Second writer</a></div><div class="hat-actions-container"><button class="jsVueComponent"><svg><use href="#ic_thumbs-up"></use></svg>1 234</button><button class="jsVueComponent">987</button></div><div class="fanfic-hat-cover"><img src="cover.png"></div></section>', 'https://ficbook.net/readfic/123/');
                const info = __audit.extractWorkInfo(doc);
                return { role: info.creators.find(c => c.name === 'Second writer')?.role, likes: info.stats.likes, follow: Boolean(info.followNode), cover: info.coverUrl };
            });
            assert.equal(model.role, 'Соавтор'); assert.equal(model.likes, 1234); assert.equal(model.follow, false);
            assert.equal(model.cover, 'https://ficbook.net/readfic/123/cover.png');
        });
        await scenario('late Vue mount updates controls and retains live native button', async ({ page }) => {
            await page.getByRole('button', { name: 'Отклики', exact: true }).click();
            await page.evaluate(() => {
                const hat = document.querySelector('section.fanfic-hat');
                const actions = document.createElement('div'); actions.className = 'hat-actions-container';
                actions.innerHTML = '<button class="jsVueComponent" id="native-like"><svg><use href="#ic_thumbs-up"></use></svg>1 234</button><button class="jsVueComponent"><svg><use href="#ic_checkbox-unchecked2"></use></svg>Прочитано</button>';
                actions.firstChild.addEventListener('click', () => { window.__nativeLikeClicks = (window.__nativeLikeClicks || 0) + 1; });
                hat.appendChild(actions);
                const cover = document.createElement('div'); cover.className = 'fanfic-hat-cover'; cover.innerHTML = '<img src="/cover.png">'; hat.appendChild(cover);
            });
            await page.waitForTimeout(200);
            assert.equal(await page.locator('.m3-card-dock-read-action-pill').isVisible(), true);
            assert.equal(await page.locator('.m3-card-cover img').count(), 1);
            assert.equal((await page.getByRole('button', { name: 'Нравится', exact: true }).textContent()).trim(), '1234');
            await page.getByRole('button', { name: 'Нравится', exact: true }).click();
            assert.equal(await page.evaluate(() => window.__nativeLikeClicks), 1);
            assert.equal(await page.locator('section.fanfic-hat #native-like').count(), 1);
        }, { initial: '/readfic/123', body: workCard() });
        await scenario('progress reset removes saved text anchor and dependent resume records', async ({ page }) => {
            await page.evaluate(() => {
                localStorage.setItem('fic_pos_123_2', '0.8'); localStorage.setItem('fic_anchor_123_2', '{"offset":99}');
                localStorage.setItem('fic_last_active_123', '2'); localStorage.setItem('fic_furthest_read_123', '{"partId":"2","pct":0.8}');
                __audit.clearChapterProgress('123', '2');
            });
            assert.equal(await page.evaluate(() => localStorage.getItem('fic_anchor_123_2')), null);
            assert.equal(await page.evaluate(() => localStorage.getItem('fic_pos_123_2')), null);
            assert.equal(await page.evaluate(() => localStorage.getItem('fic_furthest_read_123')), null);
        });
        await scenario('reset of current chapter returns to its start and prevents old-anchor restore', async ({ page }) => {
            await scrollToFraction(page, 0.7);
            assert(await page.evaluate(() => Boolean(localStorage.getItem('fic_anchor_123_1'))));
            await page.evaluate(() => __audit.clearChapterProgress('123', '1'));
            await page.waitForTimeout(250);
            assert((await page.evaluate(() => scrollY)) < 20);
            assert.equal(await page.evaluate(() => Number(localStorage.getItem('fic_pos_123_1'))), 0);
        });
        await scenario('viewport resize keeps the reading anchor near its original text', async ({ page }) => {
            await scrollToFraction(page, 0.6);
            const before = await page.evaluate(() => __audit.positionTracker.capture());
            await page.setViewportSize({ width: 430, height: 760 }); await page.waitForTimeout(500);
            const after = await page.evaluate(() => __audit.positionTracker.capture());
            assert(before && after); assert(Math.abs(before.textIndex - after.textIndex) <= 2);
        });
        await scenario('tap schemes work from keyboard and dialog restores focus', async ({ page }) => {
            await page.locator('#m3-fab').click();
            await page.getByRole('button', { name: 'Режим чтения', exact: true }).click();
            await page.getByRole('menuitem', { name: 'По страницам', exact: true }).click();
            const trigger = page.getByRole('button', { name: 'Зоны и жесты', exact: true });
            await trigger.click();
            const scheme = page.getByRole('button', { name: 'Схема: Правша', exact: true });
            await scheme.focus(); await page.keyboard.press('Enter');
            assert.equal(await scheme.getAttribute('aria-pressed'), 'true');
            await page.keyboard.press('Escape'); await page.waitForTimeout(250);
            assert.equal(await trigger.evaluate(node => node === document.activeElement), true);
        });
        await t.test('failed TOC refresh can be retried without poisoning cache', async tt => {
            let fail = false;
            const e = await environment(browser, { responseFor: async (route, url, request) => {
                if (fail && request.resourceType() === 'fetch' && url.pathname === '/readfic/123') {
                    fail = false; await route.abort('failed'); return true;
                }
                return false;
            } });
            tt.after(() => e.context.close());
            await e.page.locator('#m3-fab').click(); await e.page.locator('.toc-btn').click(); await e.page.waitForTimeout(200);
            fail = true; await e.page.getByRole('button', { name: 'Обновить список глав', exact: true }).click();
            await e.page.waitForTimeout(200);
            await e.page.getByRole('button', { name: 'Обновить список глав', exact: true }).click(); await e.page.waitForTimeout(200);
            assert.equal(await e.page.locator('.m3-ch-item').count(), 3); assert.deepEqual(e.errors, []);
        });
        await t.test('refresh TOC loads additions and missing chapter nav clears old links', async tt => {
            let count = 3;
            const e = await environment(browser, { responseFor: async (route, url, request) => {
                if (request.resourceType() === 'fetch' && url.pathname === '/readfic/123') {
                    await route.fulfill({ contentType: 'text/html', body: '<ul class="list-of-fanfic-parts">' + Array.from({ length: count }, (_, i) => '<li class="part"><a class="part-link" href="/readfic/123/' + (i + 1) + '"><h3>Part</h3></a></li>').join('') + '</ul>' }); return true;
                }
                if (request.resourceType() === 'fetch' && url.pathname.endsWith('/2')) { await route.fulfill({ contentType: 'text/html', body: chapter(2, { navigation: false }) }); return true; }
                return false;
            } });
            tt.after(() => e.context.close());
            await e.page.locator('#m3-fab').click(); await e.page.locator('.toc-btn').click(); await e.page.waitForTimeout(100);
            assert.equal(await e.page.locator('.m3-ch-item').count(), 3); count = 4;
            await e.page.getByRole('button', { name: 'Обновить список глав', exact: true }).click(); await e.page.waitForTimeout(150);
            assert.equal(await e.page.locator('.m3-ch-item').count(), 4);
            await e.page.locator('.m3-toc-sheet .m3-drag-handle-bar').click(); await nextViaUI(e.page);
            await e.page.locator('#m3-fab').click();
            assert.equal(await e.page.locator('.next-btn').getAttribute('href'), null);
            assert.equal(await e.page.locator('.next-btn').evaluate(node => node.classList.contains('disabled')), true);
        });
    });
}
