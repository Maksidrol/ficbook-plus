const test = require('node:test');
const assert = require('node:assert/strict');
const dep = require('./dependencies.cjs');
const { firefox, chromium } = dep('playwright');
const { environment, documentHtml, chapter, workCard, scrollToFraction, nextViaUI, homeBody, listCard, homePromo, requestCard, verifyHomeResumeRoundTrip, verifyPresentationLifecycle, verifyRequestsDisclosure, verifyScanMetadata, themeChallenge, themeWidgetResponse, verifyForcedTheme } = require('./browser-helpers.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function verifyCompactSidebar(page, content, nativeWide = false) {
    const initial=page.viewportSize(), toggle=page.locator('button[data-m3-owned="disclosure"]');
    for(const [width,height] of [[1200,800],[900,600],[390,844],[320,568]]) {
        await page.setViewportSize({width,height});
        if(nativeWide && width>=768) {
            await page.waitForFunction(()=>document.querySelector('[data-m3-disclosure="filters"]').dataset.m3Collapsed==='false');
            assert.equal(await toggle.isVisible(),false);
            const bounds=await page.locator(content).evaluate(node=>{const box=node.getBoundingClientRect(),parent=node.parentElement.getBoundingClientRect();return {x:box.x,width:box.width,parentX:parent.x,parentWidth:parent.width,clientWidth:document.documentElement.clientWidth};});
            assert(Math.abs(bounds.x-bounds.parentX-291)<2 && Math.abs(bounds.width-bounds.parentWidth+291)<2,JSON.stringify(bounds));
            assert(bounds.x+bounds.width<=bounds.clientWidth,JSON.stringify(bounds));
            continue;
        }
        for(const expanded of [false,true]) {
            if(expanded) await toggle.click();
            const bounds=await page.locator(content).evaluate(node=>{const box=node.getBoundingClientRect(),parent=node.parentElement.getBoundingClientRect();return {x:box.x,width:box.width,parentX:parent.x,parentWidth:parent.width,clientWidth:document.documentElement.clientWidth};});
            assert(Math.abs(bounds.width-bounds.parentWidth)<2 && Math.abs(bounds.x-bounds.parentX)<2,JSON.stringify(bounds));
            assert(bounds.x>=0 && bounds.x+bounds.width<=bounds.clientWidth,JSON.stringify(bounds));
        }
        await toggle.click();
    }
    await page.setViewportSize(initial);
}
async function attachNativeTestPort(page) {
    await page.evaluate(() => {
        window.nativeReplies = [];
        window.browser = { runtime: { connectNative() {
            return { onMessage:{addListener(fn){window.nativeReceive=fn;}},onDisconnect:{addListener(){}},postMessage(message){window.nativeReplies.push(message);} };
        } } };
        dispatchEvent(new Event('pageshow'));
    });
}
async function dragCardDock(page, { distance = 0, duration = 1200, end = 'touchend', multi = false } = {}) {
    return page.evaluate(({distance,duration,end,multi}) => {
        const target = document.querySelector('.m3-card-dock-controls');
        const dock = document.querySelector('.m3-card-dock');
        const box = target.getBoundingClientRect();
        const x = box.left + 2, startY = box.top + box.height / 2;
        const emit = (type, y, time, count = 1) => {
            const touch = { identifier:1, clientX:x, clientY:y };
            const touches = type === 'touchend' || type === 'touchcancel' ? [] : [touch];
            if (count === 2) touches.push({ identifier:2, clientX:x+20, clientY:y });
            const event = new Event(type, { bubbles:true });
            Object.defineProperties(event, { touches:{value:touches}, changedTouches:{value:[touch]}, timeStamp:{value:time} });
            target.dispatchEvent(event);
        };
        const before = dock.getBoundingClientRect().height;
        emit('touchstart',startY,1000);
        if (distance) for(let n=1;n<=8;n++) emit('touchmove',startY+distance*n/8,1000+duration*n/8);
        const during = { height:dock.getBoundingClientRect().height, opacity:document.querySelector('.m3-card-dock-scrim').style.opacity, dragging:dock.classList.contains('is-dragging') };
        if (multi) emit('touchmove',startY+distance,1000+duration+20,2);
        if (end) emit(end,startY+distance,1000+duration+30);
        return { before,during,expanded:dock.classList.contains('expanded') };
    }, {distance,duration,end,multi});
}
const coverSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="90"><rect width="60" height="90" fill="#645080"/></svg>';
const installMarkup = '<section class="dialog-content"><section class="dialog-body"><header class="heading-normal">Установите официальное приложение Фикбука</header><a href="https://play.google.com/store/apps/details?id=com.breakpoint.ficbook">Google Play</a><a href="https://apps.apple.com/us/app/ficbook/id6739503607">App Store</a></section><button type="button" class="dialog-close" onclick="window.installCloses=(window.installCloses||0)+1;this.closest(\'dialog\').close()">Закрыть предложение</button></section>';
async function coverResponse(route, url) {
    if (url.hostname !== 'assets.teinon.net') return false;
    await route.fulfill({status:200,contentType:'image/svg+xml',body:coverSvg}); return true;
}

for (const [engine, launch] of [
    ['Firefox', () => firefox.launch({ headless: true })],
    ['Chromium', () => chromium.launch({ headless: true, ...(process.platform === 'win32' ? { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' } : {}) })]
]) {
    test(engine + ': complete reading and UI flows', async t => {
        require('./browser-helpers.cjs').selectBrowserCases(t);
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
        await scenario('continuation shows five recent works with expansion dismissal undo and stable card layout',async({page})=>{
            await page.evaluate(()=>{
                for(let i=8;i>=1;i--){const id=String(100+i);localStorage.setItem('fic_pos_'+id+'_1','.4');localStorage.setItem('fic_last_active_'+id,'1');FicbookCore.rememberWork({ficId:id,title:'Работа '+id,coverUrl:'https://assets.teinon.net/cover.jpg'});FicbookCore.recordReading({ficId:id,partId:'1',partTitle:'Глава 1'});}
                dispatchEvent(new Event('pageshow'));
            });
            await page.waitForFunction(()=>document.querySelectorAll('.m3-resume-card').length===5);
            const first=await page.locator('.m3-resume-card').first().getAttribute('href');
            await page.getByRole('button',{name:'Все (8)',exact:true}).click();assert.equal(await page.locator('.m3-resume-card').count(),8);
            await page.locator('.m3-resume-dismiss').first().evaluate(n=>{window.clonedDismiss=n.cloneNode(true);n.replaceWith(window.clonedDismiss);});
            await page.waitForFunction(()=>document.querySelector('.m3-resume-dismiss')!==window.clonedDismiss);
            await page.locator('.m3-resume-dismiss').first().click();assert.equal(await page.locator('.m3-resume-card').count(),7);
            await page.locator('.m3-resume-feedback button').evaluate(n=>{window.clonedUndo=n.cloneNode(true);n.replaceWith(window.clonedUndo);});
            await page.waitForFunction(()=>document.querySelector('.m3-resume-feedback button')!==window.clonedUndo);
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_101_1')),'.4');
            await page.getByRole('button',{name:'Вернуть',exact:true}).click();assert.equal(await page.locator('.m3-resume-card').count(),8);
            assert.equal(await page.locator('.m3-resume-card').first().getAttribute('href'),first);
            await page.getByRole('button',{name:'Свернуть',exact:true}).click();assert.equal(await page.locator('.m3-resume-card').count(),5);
            assert.equal(await page.getByRole('button',{name:'Все (8)',exact:true}).count(),1);
            for(const width of [320,390,900])for(const scale of [1,2]){
                await page.setViewportSize({width,height:844});await page.evaluate(v=>FicbookCore.setUiScale(v),scale);
                await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
                const geometry=await page.locator('.m3-resume-entry').first().evaluate(n=>{const button=n.querySelector('button').getBoundingClientRect(),title=n.querySelector('strong'),range=document.createRange();range.selectNodeContents(title);return {button:button.width,titleRight:Math.max(...[...range.getClientRects()].map(r=>r.right)),buttonLeft:button.left,overflow:document.documentElement.scrollWidth-innerWidth};});
                assert.equal(geometry.button,44);assert(geometry.titleRight<=geometry.buttonLeft+2,JSON.stringify(geometry));assert(geometry.overflow<=0,JSON.stringify(geometry));
            }
            await page.locator('.m3-resume-dismiss').first().click();
            await page.getByRole('button',{name:'Все (7)',exact:true}).waitFor();
            await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.m3-resume-card').length===5);
            assert.notEqual(await page.locator('.m3-resume-card').first().getAttribute('href'),first);
        },{initial:'/',body:homeBody().replace('<p>Home</p>',homePromo()),responseFor:coverResponse});
        await scenario('mobile install promotion never leaves a visible modal or blocks the site after delayed insertion and return',async({page})=>{
            await page.waitForFunction(()=>!document.getElementById('initial-smart-banner'));
            assert.equal(await page.evaluate(()=>smartBannerInitiallyHidden),true);
            for (const className of ['android-smart-banner','ios-smart-banner','renamed-smart-banner']) {
                const hidden=await page.evaluate(className=>{
                    const banner=document.createElement('div');banner.id='late-smart-banner';banner.className=className;
                    banner.innerHTML='<div class="app-card">Книга Фанфиков</div><a class="install-link" href="https://play.google.com/store/apps/details?id=com.breakpoint.ficbook&amp;utm_source=ficbook.net">Установить</a>';
                    document.body.prepend(banner);return getComputedStyle(banner).display==='none';
                },className);
                assert.equal(hidden,true);await page.waitForFunction(()=>!document.getElementById('late-smart-banner'));
            }
            await page.evaluate(()=>{
                const banner=document.createElement('div');banner.id='hydrated-smart-banner';banner.className='changed-smart-banner';
                banner.innerHTML='<a href="/faq">Сведения</a>';document.body.prepend(banner);
            });
            assert.equal(await page.locator('#hydrated-smart-banner').count(),1);
            await page.evaluate(()=>document.querySelector('#hydrated-smart-banner a').href='https://play.google.com/store/apps/details?id=com.breakpoint.ficbook');
            await page.waitForFunction(()=>!document.getElementById('hydrated-smart-banner'));
            await page.waitForFunction(()=>!document.getElementById('initial-install'));
            assert.equal(await page.evaluate(()=>installInitiallyHidden),true);
            assert.equal(await page.evaluate(()=>installCloses),1);
            await page.locator('#ordinary-action').click();assert.equal(await page.evaluate(()=>ordinaryActions),1);
            await page.evaluate(()=>{
                const d=document.createElement('dialog');d.id='ordinary-dialog';d.className='dialog-frame-root';
                d.innerHTML='<section class="dialog-content"><header>Настройки уведомлений</header><label>Настройка<input id="ordinary-setting"></label><a href="https://play.google.com/store/apps/details?id=com.breakpoint.ficbook">Обычная ссылка</a><button type="button" id="ordinary-close">Закрыть настройки</button></section>';
                d.querySelector('button').addEventListener('click',()=>d.close());document.body.appendChild(d);d.showModal();
            });
            await page.getByRole('textbox',{name:'Настройка',exact:true}).fill('Сохранить значение');
            await page.getByRole('button',{name:'Закрыть настройки',exact:true}).click();
            assert.equal(await page.locator('#ordinary-dialog a').count(),1);
            await page.evaluate(()=>{const d=document.getElementById('ordinary-dialog');d.querySelector('a').remove();d.querySelector('header').textContent='Установите официальное приложение Фикбука';});
            await page.waitForTimeout(16000);
            const hidden=await page.evaluate(html=>{const d=document.createElement('dialog');d.id='late-install';d.className='dialog-frame-root';d.innerHTML=html;document.body.appendChild(d);d.showModal();return getComputedStyle(d).display==='none';},installMarkup);
            assert.equal(hidden,true);await page.waitForFunction(()=>!document.getElementById('late-install'));
            assert.equal(await page.locator('dialog[open]').count(),0);
            await page.evaluate(html=>{
                const d=document.createElement('dialog');d.id='changed-install';d.innerHTML=html;d.querySelector('header').textContent='Сведения';d.querySelectorAll('a')[1].remove();document.body.appendChild(d);d.showModal();
                d.querySelector('header').firstChild.data='Установите официальное приложение Фикбука';
            },installMarkup);
            await page.waitForFunction(()=>!document.getElementById('changed-install'));
            await page.evaluate(html=>{const d=document.createElement('dialog');d.id='returned-install';d.innerHTML=html;document.body.appendChild(d);d.showModal();dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));},installMarkup);
            await page.waitForFunction(()=>!document.getElementById('returned-install'));
            await page.locator('#ordinary-action').click();assert.equal(await page.evaluate(()=>ordinaryActions),2);
            assert.equal(await page.locator('#ordinary-setting').inputValue(),'Сохранить значение');
            assert.equal(await page.locator('#m3-top-bar').count(),1);assert.equal(await page.locator('#m3-bottom-nav').count(),1);
            assert.equal(await page.locator('dialog[open],.page-footer-apps,app-install-ads').count(),0);
        },{initial:'/',body:homeBody().replace('<p>Home</p>','<button id="ordinary-action" onclick="window.ordinaryActions=(window.ordinaryActions||0)+1">Действие сайта</button>')+'<div id="initial-smart-banner" class="android-smart-banner d-flex align-items-center"><div class="app-card">Книга Фанфиков</div><a class="install-link" href="https://play.google.com/store/apps/details?id=com.breakpoint.ficbook">Установить</a></div><script>window.smartBannerInitiallyHidden=getComputedStyle(document.getElementById("initial-smart-banner")).display==="none";</script><dialog id="initial-install" class="dialog-frame-root">'+installMarkup+'</dialog><script>window.installInitiallyHidden=getComputedStyle(document.getElementById("initial-install")).display==="none";document.getElementById("initial-install").showModal();</script>'});
        await scenario('continuation advances completed chapters and hides only a verified finished work',async({page})=>{
            await page.locator('#m3-book-card-root').waitFor();
            await page.evaluate(()=>{localStorage.setItem('fic_pos_123_1','.996');localStorage.setItem('fic_last_active_123','1');FicbookCore.recordReading({ficId:'123',partId:'1',partTitle:'Part 1'});});
            await page.goto('https://ficbook.net/');await page.locator('.m3-resume-card').waitFor();
            assert((await page.locator('.m3-resume-card').getAttribute('href')).endsWith('/1'));assert.equal(await page.locator('.m3-resume-text small').textContent(),'99% прочитано');
            await page.locator('.m3-resume-card').click();await page.locator('#m3-fab').waitFor();
            await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
            await page.waitForFunction(()=>Number(localStorage.getItem('fic_pos_123_1'))===1);
            await page.goto('https://ficbook.net/');await page.locator('.m3-resume-card').waitFor();
            assert((await page.locator('.m3-resume-card').getAttribute('href')).endsWith('/2'));assert.equal(await page.locator('.m3-resume-text small').textContent(),'Продолжить чтение');
            await page.locator('.m3-resume-card').click();await page.locator('#m3-fab').waitFor();
            assert.equal(await page.locator('#content').getAttribute('data-audit-part'),'2');
            await page.goto('https://ficbook.net/readfic/123/3');await page.locator('#m3-fab').waitFor();
            await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await page.waitForFunction(()=>Number(localStorage.getItem('fic_pos_123_3'))===1);
            await page.goto('https://ficbook.net/');await page.locator('#m3-bottom-nav').waitFor();assert.equal(await page.locator('.m3-resume-card').count(),0);
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_123_3')),'1');
            await page.goto('https://ficbook.net/readfic/123/3');await page.locator('#m3-fab').waitFor();await scrollToFraction(page,.3);
            await page.goto('https://ficbook.net/');await page.locator('.m3-resume-card').waitFor();assert((await page.locator('.m3-resume-card').getAttribute('href')).endsWith('/3'));
        },{initial:'/readfic/123',body:u=>u.pathname==='/'?homeBody().replace('<p>Home</p>',homePromo()):u.pathname==='/readfic/123'?'<section class="fanfic-badges"><span class="ds-label ds-label-status-finished">Завершён</span></section>'+workCard('<div class="size">3 части</div><fanfic-cover src-mobile="https://assets.teinon.net/cover.jpg"></fanfic-cover>'):chapter(Number(u.pathname.split('/')[3])),responseFor:coverResponse});
        await scenario('waiting continuation discovers a new chapter with bounded enrichment and survives manual hiding',async({page,requests})=>{
            await page.locator('#m3-book-card-root').waitFor();
            await page.evaluate(()=>{localStorage.setItem('fic_pos_123_3','1');localStorage.setItem('fic_last_active_123','3');FicbookCore.recordReading({ficId:'123',partId:'3',partTitle:'Part 3'});});
            await page.goto('https://ficbook.net/');await page.locator('.m3-resume-card').waitFor();assert.equal(await page.locator('.m3-resume-text small').textContent(),'Ожидание новых глав');
            await page.locator('.m3-resume-card').click();await page.locator('#m3-book-card-root').waitFor();
            assert.equal(new URL(page.url()).pathname,'/readfic/123');assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_123_3')),'1');
            await page.goto('https://ficbook.net/');await page.locator('.m3-resume-card').waitFor();
            await page.locator('.m3-resume-dismiss').click();assert.equal(await page.locator('.m3-resume-card').count(),0);
            await page.getByRole('button',{name:'Вернуть',exact:true}).click();await page.locator('.m3-resume-card').waitFor();
            await page.evaluate(()=>{const works=JSON.parse(localStorage.getItem('fic_work_metadata_v1'));works[0].readingIndex.checkedAt=Date.now()-16*60*1000;localStorage.setItem('fic_work_metadata_v1',JSON.stringify(works));dispatchEvent(new Event('pageshow'));});
            await page.waitForFunction(()=>document.querySelector('.m3-resume-card')?.href.endsWith('/4'));
            assert.equal(await page.locator('.m3-resume-text small').textContent(),'Продолжить чтение');
            assert.equal(requests.filter(r=>r.path==='/readfic/123'&&r.type!=='document').length,1);
            await page.locator('.m3-resume-card').click();await page.locator('#m3-fab').waitFor();assert.equal(await page.locator('#content').getAttribute('data-audit-part'),'4');
        },{initial:'/readfic/123',body:u=>u.pathname==='/'?homeBody().replace('<p>Home</p>',homePromo()):u.pathname==='/readfic/123'?'<section class="fanfic-badges"><span class="ds-label ds-label-status-in-progress">В процессе</span></section>'+workCard('<div class="size">'+(u.searchParams.has('four')?'4':'3')+' части</div><fanfic-cover src-mobile="https://assets.teinon.net/cover.jpg"></fanfic-cover>'):chapter(Number(u.pathname.split('/')[3])),responseFor:async(route,url)=>{
            if(url.pathname==='/readfic/123'&&route.request().resourceType()!=='document'){await route.fulfill({contentType:'text/html',body:documentHtml('<section class="fanfic-badges"><span class="ds-label ds-label-status-in-progress">В процессе</span></section>'+workCard('<div class="size">4 части</div><fanfic-cover src-mobile="https://assets.teinon.net/cover.jpg"></fanfic-cover>').replace('</ul>','<li class="part"><a class="part-link" href="/readfic/123/4"><h3>Part 4</h3></a></li></ul>'),{bootstrap:false})});return true;}return coverResponse(route,url);
        }});
        await scenario('general text scale covers native and dynamic text while reader font stays independent',async({page})=>{
            await page.locator('#m3-bottom-nav').waitFor();
            await page.evaluate(()=>{
                const fixture=document.createElement('section');fixture.id='ui-scale-fixture';
                fixture.innerHTML='<h2 style="font-size:24px;line-height:30px">Заголовок</h2><div style="font-size:16px"><span>Унаследованный текст</span></div><input style="font-size:14px" value="Поиск"><p style="font-size:calc(18px * var(--m3-font-scale,1))">Наш текст</p>';
                document.querySelector('main').append(fixture);
            });
            await page.locator('#m3-bottom-nav [data-tab="profile"]').click();
            await page.locator('[aria-controls="m3-profile-view-section"]').click();
            for(let i=0;i<10;i++)await page.locator('#m3-profile-view-section .m3-zoom-btn[aria-label="Увеличить"]').click();
            await page.waitForFunction(()=>getComputedStyle(document.querySelector('#ui-scale-fixture h2')).fontSize==='36px');
            assert.deepEqual(await page.locator('#ui-scale-fixture').evaluate(n=>[...n.querySelectorAll('h2,span,input,p')].map(n=>parseFloat(getComputedStyle(n).fontSize))),[36,24,21,27]);
            await page.evaluate(()=>{
                const n=document.createElement('p');n.id='dynamic-scale';n.style.fontSize='20px';n.textContent='Динамический текст';document.querySelector('main').append(n);
            });
            await page.waitForFunction(()=>getComputedStyle(document.querySelector('#dynamic-scale')).fontSize==='30px');
            await page.evaluate(()=>document.querySelector('#dynamic-scale').style.fontSize='22px');
            await page.waitForFunction(()=>getComputedStyle(document.querySelector('#dynamic-scale')).fontSize==='33px');
            for(const value of [.5,2,1.5,1,1.5]) {
                await page.evaluate(v=>FicbookCore.setUiScale(v),value);
                await page.waitForFunction(v=>parseFloat(getComputedStyle(document.querySelector('#ui-scale-fixture h2')).fontSize)===24*v,value);
                assert.equal(await page.locator('#dynamic-scale').evaluate(n=>parseFloat(getComputedStyle(n).fontSize)),22*value);
            }
            await page.goto('https://ficbook.net/readfic/123/1');await page.locator('#m3-fab').waitFor();
            await page.waitForFunction(()=>FicbookCore.getUiScale()===1.5);
            const story=await page.locator('#clean-reader-container #content p').first().evaluate(n=>getComputedStyle(n).fontSize);
            await page.evaluate(()=>FicbookCore.setUiScale(2));
            await page.waitForFunction(()=>FicbookCore.getUiScale()===2);
            assert.equal(await page.locator('#clean-reader-container #content p').first().evaluate(n=>getComputedStyle(n).fontSize),story);
            await page.locator('#m3-fab').click();await page.locator('.m3-bottom-sheet.open').waitFor();
            await page.goto('https://ficbook.net/');await page.locator('#m3-bottom-nav').waitFor();
            assert.equal(await page.evaluate(()=>FicbookCore.getUiScale()),2);
            const nav=await page.locator('#m3-bottom-nav').boundingBox();assert(nav.height>=54);
            await page.locator('#m3-bottom-nav [data-tab="profile"]').click();
            const view=page.locator('[aria-controls="m3-profile-view-section"]');
            if(await view.getAttribute('aria-expanded')!=='true')await view.click();
            await page.locator('.m3-zoom-row').waitFor();
            for(const width of [320,390,900]) {
                await page.setViewportSize({width,height:844});
                const row=await page.locator('.m3-zoom-row').evaluate(n=>({box:n.getBoundingClientRect().width,scroll:n.scrollWidth,client:n.clientWidth,buttons:[...n.querySelectorAll('button')].map(b=>({height:b.clientHeight,font:parseFloat(getComputedStyle(b).fontSize)}))}));
                assert(row.scroll<=row.client+1,JSON.stringify(row));assert(row.buttons.every(b=>b.height>=b.font),JSON.stringify({width,...row}));
            }
        },{initial:'https://ficbook.net/',body:url=>url.pathname==='/'?homeBody():chapter(Number(url.pathname.split('/')[3]||1))});
        await scenario('icon buttons change only icon color and keep menu navigation',async({page})=>{
            const {verifyIconFeedback}=require('./browser-helpers.cjs');
            await page.locator('#m3-bottom-nav').waitFor();
            await verifyIconFeedback(page,page.locator('#m3-bottom-nav [data-tab="collections"]'));
            await verifyIconFeedback(page,page.locator('#m3-bottom-nav a.is-active').first());
            await verifyIconFeedback(page,page.locator('#m3-search-row .btn-top-bar').first());
            const collectionBox=await page.locator('#m3-bottom-nav [data-tab="collections"]').boundingBox();
            await page.touchscreen.tap(collectionBox.x+collectionBox.width/2,collectionBox.y+collectionBox.height/2);
            await page.waitForURL('**/home/collections');await page.locator('#m3-bottom-nav a.is-active').waitFor();
            assert.equal(await page.locator('#m3-bottom-nav a.is-active').getAttribute('data-tab'),'collections');
            await page.goto('https://ficbook.net/readfic/123/1');await page.locator('#m3-fab').waitFor();
            await verifyIconFeedback(page,page.locator('#m3-fab'));
            const fabBox=await page.locator('#m3-fab').boundingBox();await page.touchscreen.tap(fabBox.x+fabBox.width/2,fabBox.y+fabBox.height/2);await page.locator('.m3-bottom-sheet.open').waitFor();
            await verifyIconFeedback(page,page.locator('.m3-connected-btn.toc-btn'));
            await page.locator('.m3-connected-btn.toc-btn').click();await page.locator('.m3-toc-sheet.open').waitFor();
            await page.evaluate(()=>FicbookCore.handleBack());
            await page.goto('https://ficbook.net/readfic/123');await page.locator('#m3-book-card-root').waitFor();
            await verifyIconFeedback(page,page.getByRole('button',{name:'Выйти из читалки',exact:true}));
            await verifyIconFeedback(page,page.locator('.m3-card-dock-icon-btn').first());
        },{initial:'/',body:url=>url.pathname.startsWith('/readfic/')?(url.pathname.split('/')[3]?chapter(Number(url.pathname.split('/')[3])):workCard()):homeBody().replace('<div class="d-contents"></div>','<div class="d-contents"><button class="btn-top-bar" aria-label="Уведомления"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg></button></div>')});
        await scenario('navigation mounts before delayed HTML completes and retains controls through page repair',async({page,context})=>{
            const geometry=()=>page.evaluate(()=>['#m3-top-bar','#m3-search-row','#m3-search-slot','#m3-notifications-slot','#m3-downloads-placeholder','#m3-sections-toggle',...['home','collections','profile'].flatMap(tab=>['#m3-bottom-nav [data-tab="'+tab+'"]','#m3-bottom-nav [data-tab="'+tab+'"] .m3-nav-label'])].map(selector=>{
                const r=document.querySelector(selector).getBoundingClientRect();return {selector,x:r.x,y:r.y,width:r.width,height:r.height};
            }));
            await page.waitForFunction(()=>document.querySelector('#m3-bottom-nav [data-tab="profile"] .m3-nav-label')?.textContent==='Audit Reader');
            const originalGeometry=await geometry();
            let release, releaseBody;
            const gate=new Promise(resolve=>{release=resolve;});
            const bodyGate=new Promise(resolve=>{releaseBody=resolve;});
            await context.route('**/navigation-delay.js',async route=>{await gate;await route.fulfill({contentType:'application/javascript',body:''});});
            await context.route('**/navigation-body-delay.js',async route=>{await bodyGate;await route.fulfill({contentType:'application/javascript',body:''});});
            await context.route('**/home/collections',route=>{
                const body=homeBody().replace('<p>Home</p>',listCard()).replace('</main>','</main><script src="/navigation-body-delay.js"></script>');
                const html=documentHtml(body), end=html.lastIndexOf('</head>');
                return route.fulfill({contentType:'text/html',body:html.slice(0,end)+'<script src="/navigation-delay.js"></script>'+html.slice(end)});
            });
            try {
                await page.locator('#m3-bottom-nav [data-tab="collections"]').click({noWaitAfter:true});
                await page.waitForURL('https://ficbook.net/home/collections',{waitUntil:'commit'});
                await page.waitForFunction(()=>document.readyState==='loading' && document.getElementById('m3-top-bar') && document.getElementById('m3-bottom-nav'));
                for (const selector of ['#m3-top-bar','#m3-bottom-nav']) {
                    const state=await page.locator(selector).evaluate(node=>{const css=getComputedStyle(node);return {display:css.display,visibility:css.visibility};});
                    assert.notEqual(state.display,'none'); assert.equal(state.visibility,'visible');
                }
                assert.equal(await page.locator('#m3-bottom-nav [data-tab="collections"]').getAttribute('aria-current'),'page');
                assert.equal(await page.evaluate(()=>document.body===null),true,'The menus must already be visible while the document head is still loading');
                assert.equal(await page.locator('#m3-bottom-nav [data-tab="profile"] .m3-nav-label').textContent(),'Audit Reader');
                assert.deepEqual(await geometry(),originalGeometry);
                await page.locator('#m3-bottom-nav [data-tab="profile"]').evaluate(n=>n.click());
                assert.equal(page.url(),'https://ficbook.net/home/collections','An early cached name must not authorize navigation before the site DOM arrives');
                await page.evaluate(()=>{window.originalTop=document.getElementById('m3-top-bar');window.originalBottom=document.getElementById('m3-bottom-nav');});
                release();
                await page.waitForFunction(()=>document.readyState==='loading' && document.body && document.querySelector('article.fanfic-inline'));
                await page.waitForTimeout(900);
                assert.equal(await page.evaluate(()=>getComputedStyle(document.body).visibility),'hidden','A slow response must not expose unprepared content after the old 800 ms deadline');
                await page.evaluate(()=>document.head.querySelectorAll('style').forEach(node=>node.remove()));
                await page.waitForFunction(()=>document.getElementById('ficbook-home-cleanup') && document.getElementById('m3-home-anti-fouc'));
                assert.equal(await page.evaluate(()=>getComputedStyle(document.body).visibility),'hidden');
                assert.equal(await page.locator('#m3-top-bar').isVisible(),true);
                assert.equal(await page.locator('#m3-bottom-nav').isVisible(),true);
            } finally { release(); releaseBody(); }
            await page.waitForLoadState('domcontentloaded');
            await page.waitForFunction(()=>!document.getElementById('m3-home-anti-fouc'));
            assert.deepEqual(await geometry(),originalGeometry);
            assert.equal(await page.locator('article.fanfic-inline').getAttribute('data-m3-compact'),'true');
            assert.equal(await page.evaluate(html=>{
                const main=document.querySelector('main'); main.insertAdjacentHTML('beforeend',html); const added=main.lastElementChild;
                return new Promise(resolve=>requestAnimationFrame(()=>resolve(added.hasAttribute('data-m3-compact'))));
            },listCard({id:'456'})),true,'Late site cards must be adapted before their next paint');
            assert.equal(await page.locator('#m3-top-bar').isVisible(),true);
            assert.equal(await page.locator('#m3-bottom-nav').isVisible(),true);
            assert.equal(await page.evaluate(()=>document.getElementById('m3-top-bar')===originalTop && document.getElementById('m3-bottom-nav')===originalBottom && originalTop.parentElement===document.body && originalBottom.parentElement===document.body),true);
            await page.evaluate(()=>{
                originalTop.remove(); originalBottom.remove();
                dispatchEvent(new Event('pageshow'));
            });
            await page.waitForFunction(()=>originalTop.isConnected && originalBottom.isConnected);
            assert.equal(await page.locator('#m3-top-bar').count(),1);
            assert.equal(await page.locator('#m3-bottom-nav').count(),1);
            await page.locator('#m3-sections-toggle').click();
            assert.equal(await page.locator('#m3-sections-toggle').getAttribute('aria-expanded'),'true');
            await page.addScriptTag({content:require('node:fs').readFileSync(require('node:path').resolve('app/src/main/assets/ficbook_extension/ficbook_home.js'),'utf8')});
            assert.equal(await page.evaluate(()=>document.getElementById('m3-top-bar')===originalTop && document.getElementById('m3-bottom-nav')===originalBottom),true);
            assert.equal(await page.locator('#m3-sections-toggle').getAttribute('aria-expanded'),'true');
            await page.locator('#m3-sections-toggle').click();
            await page.locator('#m3-bottom-nav [data-tab="home"]').click();
            await page.waitForURL('https://ficbook.net/');
            assert.equal(await page.locator('#m3-bottom-nav [data-tab="home"]').getAttribute('aria-current'),'page');
        },{initial:'/',body:homeBody()});
        await scenario('navigation slots retain geometry through late controls, profile changes and logout',async({page})=>{
            await page.locator('#m3-top-bar').waitFor();
            const geometry=()=>page.evaluate(()=>['#m3-search-slot','#m3-notifications-slot','.m3-sections-chevron','#m3-bottom-nav [data-tab="profile"]','#m3-bottom-nav [data-tab="profile"] svg','#m3-bottom-nav [data-tab="profile"] .m3-nav-label'].map(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.x,r.y,r.width,r.height];}));
            const before=await geometry();
            await page.evaluate(()=>{
                document.querySelector('#m3-search-slot .site-search').innerHTML='<div class="site-search-panel"><input placeholder="Поиск"></div>';
                document.querySelector('#m3-notifications-slot .d-contents').innerHTML='<button class="btn-top-bar" aria-label="Уведомления"></button>';
            });
            await page.waitForTimeout(100);
            assert.equal(await page.locator('#m3-search-placeholder').evaluate(n=>n.hidden),false);
            assert.equal(await page.locator('#m3-notifications-placeholder').evaluate(n=>n.hidden),false);
            const bellBox=await page.locator('#m3-notifications-placeholder svg').boundingBox();
            await page.evaluate(()=>{
                const search=document.querySelector('#m3-search-slot .site-search'), notifications=document.querySelector('#m3-notifications-slot .d-contents');
                window.originalNativeSearch=search;
                search.innerHTML='<button class="site-search-toggle" aria-label="Открыть поиск"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg></button>';
                search.firstChild.onclick=()=>window.nativeSearchClicks=(window.nativeSearchClicks||0)+1;
                notifications.innerHTML='<button class="btn-top-bar" aria-label="Уведомления"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg></button>';
                document.querySelector('.top-bar .user-menu img').alt='ОченьДлинноеИмяПользователя'.repeat(5);
            });
            await page.waitForFunction(()=>document.getElementById('m3-search-slot').hasAttribute('data-m3-action-ready')&&document.getElementById('m3-notifications-slot').hasAttribute('data-m3-action-ready')&&document.querySelector('#m3-bottom-nav [data-tab="profile"] .m3-nav-label').textContent.startsWith('ОченьДлинное'));
            assert.equal(await page.locator('#m3-search-placeholder').evaluate(n=>n.hidden),false);
            assert.equal(await page.locator('#m3-notifications-placeholder').evaluate(n=>n.hidden),false);
            assert.deepEqual(await geometry(),before);
            assert.deepEqual(await page.locator('#m3-notifications-slot button svg').boundingBox(),bellBox);
            await page.evaluate(()=>{const badge=document.createElement('span');badge.className='count-badge';badge.textContent='42';document.querySelector('#m3-notifications-slot button').append(badge);});
            assert.deepEqual(await page.locator('#m3-notifications-slot button svg').boundingBox(),bellBox);
            await page.getByRole('button',{name:'Открыть поиск',exact:true}).click();assert.equal(await page.evaluate(()=>nativeSearchClicks),1);
            assert.equal(await page.evaluate(()=>originalNativeSearch===document.querySelector('#m3-search-slot .site-search')),true);
            await page.evaluate(()=>{
                const top=document.querySelector('.top-bar'), next=document.createElement('div');next.className='top-bar';
                next.innerHTML='<div class="user-menu"><div class="user-avatar"><img alt="Другой пользователь"></div></div><div class="top-bar-actions"><div class="site-search"><button class="site-search-toggle" aria-label="Новый поиск"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg></button></div><div class="d-contents"></div></div>';
                next.querySelector('button').onclick=()=>window.newSearchClicks=(window.newSearchClicks||0)+1;top.replaceWith(next);
            });
            await page.waitForFunction(()=>document.querySelector('#m3-bottom-nav [data-tab="profile"] .m3-nav-label').textContent==='Другой пользователь');
            assert.deepEqual(await geometry(),before);await page.getByRole('button',{name:'Новый поиск',exact:true}).click();assert.equal(await page.evaluate(()=>newSearchClicks),1);
            await page.evaluate(()=>{document.querySelector('.top-bar .user-menu').remove();const login=document.createElement('a');login.href='/login';login.textContent='Войти';document.querySelector('.top-bar').append(login);});
            await page.waitForFunction(()=>document.querySelector('#m3-bottom-nav [data-tab="profile"] .m3-nav-label').textContent==='Профиль');
            assert.equal(await page.evaluate(()=>sessionStorage.getItem('ficbook_navigation_profile_v1')),null);assert.deepEqual(await geometry(),before);
            await page.locator('#m3-bottom-nav [data-tab="profile"]').click();await page.waitForURL('**/login');
        },{initial:'/',body:homeBody()});
        await scenario('navigation text stays centered with short and long names and grouped section arrow',async({page})=>{
            const {verifyNavigationTextAlignment}=require('./browser-helpers.cjs');
            await page.locator('#m3-bottom-nav').waitFor();await page.locator('#m3-sections-toggle').click();
            for(const width of [320,390,640]) for(const scale of [1,1.4]) for(const name of ['Я','Audit Reader','НачалоОченьДлинногоИмениПользователя1234567890']) {
                await page.setViewportSize({width,height:844});
                await page.evaluate(({scale,name})=>{
                    document.documentElement.style.setProperty('--m3-font-scale',String(scale));
                    document.querySelector('.top-bar .user-menu img').alt=name;
                    document.querySelector('.m3-sections-title').textContent=name==='Я'?'Главная':'Очень длинное название раздела сайта';
                },{scale,name});
                await page.waitForFunction(name=>document.querySelector('[data-tab="profile"] .m3-nav-label').textContent===name,name);
                await verifyNavigationTextAlignment(page);
            }
            await page.locator('#m3-bottom-nav [data-tab="collections"]').click();await page.waitForURL('**/home/collections');
            await page.locator('#m3-sections-toggle').click();await verifyNavigationTextAlignment(page);
            await page.locator('#m3-sections-toggle').click();
            await page.locator('#m3-bottom-nav [data-tab="home"]').click();await page.waitForURL('https://ficbook.net/');await verifyNavigationTextAlignment(page);
        },{initial:'/',body:homeBody()});
        await scenario('notification counts remain centered without moving their icon or unhiding zero',async({page})=>{
            const badge=page.locator('#m3-notifications-slot .count-badge');await badge.waitFor();
            const icon=page.locator('#m3-notifications-placeholder svg'), before=await icon.boundingBox();
            for(const kind of ['count-badge','top-bar-badge','notifications-badge']) for(const display of ['block','flex','grid']) for(const value of ['1','12','99+','1000']) {
                const delta=await page.locator('#m3-notifications-slot span').evaluate((n,{kind,display,value})=>{
                    n.className=kind;n.style.display=display;n.textContent=value;
                    const range=document.createRange();range.selectNodeContents(n);const text=range.getBoundingClientRect(), box=n.getBoundingClientRect();
                    return {x:text.x+text.width/2-box.x-box.width/2,y:text.y+text.height/2-box.y-box.height/2};
                },{kind,display,value});
                assert(Math.abs(delta.x)<1,JSON.stringify({kind,display,value,delta}));assert(Math.abs(delta.y)<1,JSON.stringify({kind,display,value,delta}));
                assert.deepEqual(await icon.boundingBox(),before);
            }
            await page.locator('#m3-notifications-slot span').evaluate(n=>{n.textContent='0';n.style.display='none';});
            assert.equal(await page.locator('#m3-notifications-slot span').evaluate(n=>getComputedStyle(n).display),'none');
            assert.deepEqual(await icon.boundingBox(),before);
        },{initial:'/',body:homeBody().replace('<div class="d-contents"></div>','<div class="d-contents"><button class="btn-top-bar" aria-label="Уведомления"><svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg><span class="count-badge">1</span></button></div>')});
        await scenario('notification badge and nested popup keep their anchors when opened and resized',async({page})=>{
            const toggle=page.locator('#notification-toggle'), badge=page.locator('#notification-toggle .count-badge'), group=page.locator('#notification-toggle .top-bar-badge'), panel=page.locator('.notifications-dropdown-content');
            await toggle.waitFor();
            await page.addStyleTag({content:'body{min-height:1200px}.notification .icon{min-width:1em;font-size:24px}'});
            await page.evaluate(()=>document.getElementById('notification-toggle').onclick=()=>{const panel=document.querySelector('.notifications-dropdown-content');panel.hidden=!panel.hidden;});
            for(const selector of ['#m3-search-placeholder svg','#m3-notifications-placeholder svg']) {
                const drawing=await page.locator(selector).evaluate(svg=>{const path=svg.querySelector('path').getBBox();return {width:path.width*svg.clientWidth/svg.viewBox.baseVal.width,height:path.height*svg.clientHeight/svg.viewBox.baseVal.height};});
                assert(drawing.width>20&&drawing.height>20,'Prepared icons must retain the full size of the site glyphs');
            }
            for(const width of [320,390,640,900,1200]) {
                await page.setViewportSize({width,height:844});
                const before=await page.locator('#m3-search-row').boundingBox(), bell=await page.locator('#m3-notifications-placeholder svg').boundingBox();
                for(const value of ['1','12','99+']) {
                    await badge.evaluate((node,value)=>node.textContent=value,value);
                    const box=await badge.boundingBox();
                    const groupBox=await group.boundingBox();
                    assert(Math.abs(groupBox.x+groupBox.width-bell.x-bell.width)<=3,'The counter container must overlap the bell corner');
                    assert.equal(await group.evaluate(n=>getComputedStyle(n).backgroundColor),'rgba(0, 0, 0, 0)');
                    assert.equal(await group.evaluate(n=>getComputedStyle(n).transform),'none');
                    assert.equal(await page.locator('#notification-toggle .important-badge').isVisible(),false);
                    assert.equal(await group.evaluate(n=>[...n.children].filter(c=>c.getBoundingClientRect().width>0).length),1);
                    assert.equal(groupBox.width,box.width);
                    assert(box.x>=groupBox.x&&box.x+box.width<=groupBox.x+groupBox.width);
                    await toggle.click();await panel.waitFor({state:'visible'});
                    assert.deepEqual(await page.locator('#m3-search-row').boundingBox(),before);
                    assert.deepEqual(await page.locator('#m3-notifications-placeholder svg').boundingBox(),bell);
                    assert.deepEqual(await badge.boundingBox(),box);
                    const popup=await panel.boundingBox();assert(popup.x>=7&&popup.x+popup.width<=width-7);assert.equal(Math.round(popup.y),48);
                    assert.equal(Math.round(popup.width),Math.min(420,await page.evaluate(()=>document.documentElement.clientWidth)-16));
                    const headerButton=await page.locator('#notification-mark-read').boundingBox();assert(headerButton.width>100);
                    assert.equal(await page.locator('#notification-panel-svg').evaluate(n=>getComputedStyle(n).opacity),'1');
                    assert.equal((await page.locator('#notification-settings svg').boundingBox()).width,20);
                    assert.equal((await page.locator('#notification-panel-svg').boundingBox()).width,22);
                    assert.equal(await page.locator('#popup-important-count').isVisible(),true);
                    await page.locator('#notification-mark-read').click();assert.equal(await page.evaluate(()=>window.markReadClicks),value==='1'?1:value==='12'?2:3);
                    await toggle.click();assert.equal(await panel.isVisible(),false);
                }
                await page.evaluate(()=>window.markReadClicks=0);
            }
            await page.locator('#notification-toggle .important-badge').evaluate(n=>{const replacement=n.cloneNode(true);replacement.textContent='9+';n.replaceWith(replacement);});
            assert.equal(await page.locator('#notification-toggle .important-badge').isVisible(),false);
        },{initial:'/',body:homeBody().replace('<div class="d-contents"></div>',
            '<style>.v-dropdown-menu-panel{position:absolute;right:0;top:100%}.notifications-dropdown-content{width:400px;min-width:380px}.notifications-header{display:flex;justify-content:space-between}.notifications-header .action-btn{font-size:12px}.notifications-header .btn-top-bar{width:160px;padding:10px}.notifications-dropdown-content[hidden]{display:none}.notifications-dropdown{position:unset}.v-dropdown-menu-toggle{padding:0}.svg-icon{width:1em;height:1em}.top-bar-badge{position:absolute;top:8px;right:12px;transform:translate(50%);display:flex}.count-badge{position:relative;padding:1px 3px;background:red}.important-badge{position:relative;left:-5px;padding:1px 3px 1px 7px;background:blue}</style>'+
            '<div class="d-contents"><div class="v-dropdown-menu notifications-dropdown"><button id="notification-toggle" class="v-dropdown-menu-toggle" aria-label="Уведомления"><span class="btn-top-bar"><svg viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg><span class="top-bar-badge"><span class="count-badge">1</span><span class="important-badge">2</span></span></span></button>'+
            '<div class="v-dropdown-menu-panel"><div class="notifications-dropdown-content" hidden><div class="notifications-header"><span class="font-bold">Уведомления</span><a id="notification-settings" class="action-btn"><svg class="svg-icon" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg></a><button id="notification-mark-read" class="btn-top-bar action-btn" onclick="window.markReadClicks=(window.markReadClicks||0)+1">Прочитать все</button></div><div class="important-notifications"><span id="popup-important-count" class="important-badge">2 важных уведомления</span></div><div class="notification"><svg id="notification-panel-svg" class="icon svg-icon" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg>Новое уведомление</div></div></div></div></div>')});
        await scenario('toolbar icons stay identical through delayed and replaced native controls',async({page})=>{
            const search=page.locator('#m3-search-placeholder svg'), bell=page.locator('#m3-notifications-placeholder svg');
            await search.waitFor();await bell.waitFor();
            const firstSearch=await search.screenshot(), firstBell=await bell.screenshot();
            await page.evaluate(()=>{window.preparedSearch=document.querySelector('#m3-search-placeholder svg');window.preparedBell=document.querySelector('#m3-notifications-placeholder svg');});
            const check=async()=>{
                assert.equal(await page.evaluate(()=>preparedSearch===document.querySelector('#m3-search-placeholder svg')&&preparedBell===document.querySelector('#m3-notifications-placeholder svg')),true);
                assert.deepEqual(await search.screenshot(),firstSearch);assert.deepEqual(await bell.screenshot(),firstBell);
            };
            await page.evaluate(()=>{
                document.querySelector('#m3-search-slot .site-search').innerHTML='<button class="site-search-toggle" aria-label="Поиск"></button><div class="site-search-panel" style="position:fixed;top:48px;left:8px;right:8px"><input id="native-search-value" placeholder="Нативный поиск"><svg id="search-panel-icon" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg></div>';
                document.querySelector('#m3-notifications-slot .d-contents').innerHTML='<button class="btn-top-bar" aria-label="Уведомления"></button><div class="notifications-dropdown-content" hidden><svg id="notification-panel-icon" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg></div>';
                document.querySelector('.site-search-toggle').onclick=()=>{window.searchClicks=(window.searchClicks||0)+1;document.querySelector('#m3-search-slot .site-search').classList.toggle('is-open');};
                document.querySelector('#m3-notifications-slot button').onclick=()=>{window.bellClicks=(window.bellClicks||0)+1;document.querySelector('.notifications-dropdown-content').hidden=false;};
            });
            await check();
            await page.evaluate(()=>document.querySelectorAll('#m3-search-slot button,#m3-notifications-slot button').forEach(button=>{
                button.innerHTML='<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';button.parentElement.style.background='lime';
            }));
            await page.waitForFunction(()=>document.getElementById('m3-search-slot').hasAttribute('data-m3-action-ready'));
            assert.equal(await page.locator('#m3-search-slot button svg').evaluate(n=>getComputedStyle(n).opacity),'0');
            assert.equal(await page.locator('#m3-notifications-slot button svg').evaluate(n=>getComputedStyle(n).opacity),'0');
            await check();
            await page.evaluate(()=>document.querySelectorAll('#m3-search-slot button,#m3-notifications-slot button').forEach(button=>button.innerHTML='<svg viewBox="0 0 24 24"><path d="M12 2L2 22h20z"/></svg>'));
            await check();
            await page.getByRole('button',{name:'Поиск',exact:true}).click();await page.getByPlaceholder('Нативный поиск').fill('Сохранённый запрос');
            await page.evaluate(()=>{window.nativeSearchInput=document.getElementById('native-search-value');document.querySelector('#m3-search-slot button svg').replaceWith(document.createElementNS('http://www.w3.org/2000/svg','svg'));});
            assert.equal(await page.evaluate(()=>nativeSearchInput===document.getElementById('native-search-value')),true);
            assert.equal(await page.getByPlaceholder('Нативный поиск').inputValue(),'Сохранённый запрос');
            assert.equal(await page.locator('#search-panel-icon').evaluate(n=>getComputedStyle(n).opacity),'1');
            await page.getByRole('button',{name:'Уведомления',exact:true}).click();
            assert.equal(await page.evaluate(()=>searchClicks),1);assert.equal(await page.evaluate(()=>bellClicks),1);
            assert.equal(await page.locator('#notification-panel-icon').evaluate(n=>getComputedStyle(n).opacity),'1');
            await page.evaluate(()=>{document.querySelector('.notifications-dropdown-content').hidden=true;document.querySelector('#m3-search-slot .site-search').classList.remove('is-open');document.getElementById('m3-search-placeholder').remove();});
            await page.waitForFunction(()=>preparedSearch.isConnected);await check();
            await page.locator('#m3-bottom-nav [data-tab="collections"]').click();await page.waitForURL('**/home/collections');
            assert.deepEqual(await search.screenshot(),firstSearch);assert.deepEqual(await bell.screenshot(),firstBell);
        },{initial:'/',body:homeBody()});
        await scenario('native header search and guest bell remain usable across mobile and tablet breakpoints',async({page})=>{
            const search=page.locator('#m3-search-slot .site-search'), panel=search.locator('.site-search-panel'), input=search.locator('input');
            await page.evaluate(()=>{
                window.nativeSearch=document.querySelector('.site-search');window.nativeSearchInput=document.querySelector('.site-search-input');
                nativeSearch.querySelector('.site-search-toggle').onclick=()=>nativeSearch.classList.add('is-open');
                nativeSearch.querySelector('.site-search-close').onclick=()=>nativeSearch.classList.remove('is-open');
                nativeSearchInput.addEventListener('keydown',event=>{if(event.key==='Enter')window.submittedSearch=nativeSearchInput.value;});
            });
            assert.equal(await page.locator('#m3-notifications-slot #guest-bell').count(),1);
            assert.equal(await page.locator('#m3-search-row .auth-btn').count(),0);
            assert.equal(await page.locator('.top-bar #guest-login').count(),1);
            assert.equal(await page.locator('#m3-notifications-slot .count-badge').count(),1);
            for(const [width,height] of [[1200,800],[900,600],[390,844],[320,568],[800,1200]]) {
                await page.setViewportSize({width,height});
                const toolbar=await page.locator('#m3-search-row').boundingBox();
                await search.locator('.site-search-toggle').click();
                const box=await panel.boundingBox(), usable=await input.boundingBox(), clientWidth=await page.evaluate(()=>document.documentElement.clientWidth);
                assert(box.x>=7 && box.x+box.width<=clientWidth-7 && box.y===48,JSON.stringify(box));
                assert(box.width>250 && box.width<=600 && box.y+box.height<=height-60,JSON.stringify(box));
                assert(usable.width>100 && usable.x>=box.x && usable.x+usable.width<=box.x+box.width,JSON.stringify(usable));
                assert.deepEqual(await page.locator('#m3-search-row').boundingBox(),toolbar);
                await input.fill('Гарри Поттер');await input.press('Enter');assert.equal(await page.evaluate(()=>submittedSearch),'Гарри Поттер');
                assert.equal(await page.evaluate(()=>nativeSearchInput===document.querySelector('.site-search-input')),true);
                await search.locator('.site-search-close').click();assert.equal(await panel.isVisible(),false);
                assert.equal(await input.inputValue(),'Гарри Поттер');
            }
            await page.evaluate(()=>{
                window.savedGuestBell=document.getElementById('guest-bell');savedGuestBell.remove();
                const wrapper=document.createElement('div');wrapper.className='d-contents';document.querySelector('.top-bar-actions').append(wrapper);window.delayedLoginWrapper=wrapper;
            });
            await page.waitForFunction(()=>delayedLoginWrapper.parentElement.id==='m3-notifications-slot');
            await page.evaluate(()=>delayedLoginWrapper.innerHTML='<a href="#" class="auth-btn">Войти</a>');
            await page.waitForFunction(()=>delayedLoginWrapper.closest('.top-bar-actions'));
            await page.evaluate(()=>document.querySelector('.top-bar-actions').append(savedGuestBell));
            await page.waitForFunction(()=>savedGuestBell.parentElement.id==='m3-notifications-slot');
            assert.equal(await page.locator('#m3-notifications-slot .auth-btn').count(),0);
            assert.equal(await page.locator('#m3-notifications-slot #guest-bell').count(),1);
        },{initial:'/',boundedObservers:true,body:homeBody().replace('<div class="site-search"></div>',
            '<style>.site-search{width:300px;height:40px;position:relative}.site-search-toggle{display:none}.site-search-panel{display:flex;flex-direction:column}.is-open .site-search-panel{position:absolute;top:-8px;left:-8px;width:calc(100% + 16px);padding:8px}.site-search-input-row{display:flex;align-items:center;gap:12px;height:40px;padding:0 12px}.site-search-input{flex:1;min-width:0}.site-search-content{height:1200px;flex-shrink:0}@media(max-width:767px){.is-open .site-search-panel{position:fixed;inset:0;width:auto;border-radius:0}}</style>'+
            '<div class="site-search"><button class="site-search-toggle btn-top-bar" aria-label="Поиск по сайту"><svg viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg></button><div class="site-search-panel"><div class="site-search-input-row"><button class="site-search-close" aria-label="Закрыть поиск">×</button><input class="site-search-input" type="search" placeholder="Поиск"><svg viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg></div><div class="site-search-content">Результаты</div></div></div>').replace('<div class="d-contents"></div>',
            '<div><a id="guest-bell" class="btn-top-bar" href="/register"><svg class="ic_bell" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg><span class="top-bar-badge"><span class="count-badge">1</span></span></a><div class="d-contents"><a id="guest-login" href="#"><span class="auth-btn">Войти</span></a></div></div>')});
        await scenario('unknown reading route keeps verification dark and interactive through theme resets',async e=>{
            await verifyForcedTheme(e);
            assert.equal(await e.page.locator('#m3-book-card-root').count(),0);
            assert.equal(await e.page.locator('#ficbook-m3-reader-styles').count(),0);
        },
            {initial:'/readfic/my-work',body:themeChallenge(),responseFor:themeWidgetResponse,boundedObservers:true,colorScheme:'dark',seed:{darkTheme:'0',ficbook_m3_settings:JSON.stringify({customBg:'#FAF5EA',customText:'#000000'})}});
        await scenario('home verification stays dark with blocked storage and preserves its iframe',verifyForcedTheme,
            {initial:'/',body:themeChallenge(),responseFor:themeWidgetResponse,boundedObservers:true,colorScheme:'dark',unavailableStorage:true});
        await scenario('forced site theme retains the reader custom palette',async({page})=>{
            await page.evaluate(()=>{__audit.settings.set('customBg','#203040');__audit.settings.set('customText','#CCDDEE');});
            await page.waitForTimeout(100);
            assert.deepEqual(await page.evaluate(()=>[getComputedStyle(document.body).backgroundColor,getComputedStyle(document.body).color]),['rgb(32, 48, 64)','rgb(204, 221, 238)']);
            assert((await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme)).includes('dark'));
        });
        await scenario('native health preserves real dialogs and repairs detached overlays without losing reader position',async({page})=>{
            await attachNativeTestPort(page);
            await page.evaluate(()=>{__audit.openSettingsSheet();window.originalSheet=document.querySelector('[aria-label="Настройки чтения"]');originalSheet.insertAdjacentHTML('beforeend','<input id="resume-field" value="Keep this value">');});
            await page.waitForTimeout(100);
            const before=await page.evaluate(()=>localStorage.getItem('fic_pos_123_1'));
            await page.evaluate(()=>nativeReceive({type:'health',id:1}));await page.waitForTimeout(100);
            assert.equal(await page.locator('#resume-field').inputValue(),'Keep this value');
            assert.equal(await page.evaluate(()=>originalSheet===document.querySelector('[aria-label="Настройки чтения"]')),true);
            assert.equal(await page.evaluate(()=>document.getElementById('clean-reader-container').inert),true);
            await page.evaluate(()=>{originalSheet.remove();nativeReceive({type:'health',id:2});});
            await page.waitForFunction(()=>!document.getElementById('clean-reader-container').inert);
            assert.equal(await page.locator('.m3-bottom-sheet-scrim.open').count(),0);
            assert.equal(Number(await page.evaluate(()=>localStorage.getItem('fic_pos_123_1'))),Number(before));
            await page.evaluate(()=>__audit.openSettingsSheet());
            await page.waitForSelector('[aria-label="Настройки чтения"].open');
            assert.equal(await page.locator('[aria-label="Настройки чтения"]').count(),1);
            await page.getByRole('button',{name:'Закрыть настройки',exact:true}).click();
            assert.equal(await page.evaluate(()=>document.getElementById('clean-reader-container').inert),false);
        },{seed:{fic_pos_123_1:'0.6'}});
        await scenario('native recovery restores single-part reader mode and never guesses a chapter from an index',async({page})=>{
            await attachNativeTestPort(page);
            assert.equal(await page.locator('#m3-book-card-root').count(),1);
            await page.evaluate(()=>nativeReceive({type:'restore-reader',id:1,url:'https://ficbook.net/readfic/other'}));
            assert.equal(await page.locator('#clean-reader-container').count(),0);
            await page.evaluate(()=>{window.historyLength=history.length;nativeReceive({type:'health',id:2,restoreReader:true});});
            await page.waitForSelector('#clean-reader-container');
            await page.waitForFunction(()=>Math.abs(scrollY/(document.documentElement.scrollHeight-innerHeight)-0.65)<0.025);
            assert.equal(await page.locator('#m3-book-card-root').count(),0);
            assert.equal(await page.evaluate(()=>FicbookCore.peekNavigationIntent().read),false);
            assert.equal(await page.evaluate(()=>nativeReplies.at(-1).reader),true);
            await page.evaluate(()=>nativeReceive({type:'health',id:3,restoreReader:true}));
            assert.equal(await page.evaluate(()=>history.length===historyLength),true);
            assert.equal(await page.locator('#m3-fab').count(),1);
            await page.evaluate(()=>__audit.openSettingsSheet());await page.waitForSelector('[aria-label="Настройки чтения"].open');
            await page.goto('https://ficbook.net/readfic/123?index=1',{waitUntil:'domcontentloaded'});await page.waitForTimeout(200);
            await attachNativeTestPort(page);await page.evaluate(()=>nativeReceive({type:'health',id:4,restoreReader:true}));
            assert.equal(await page.locator('#m3-book-card-root').count(),1);
            assert.equal(await page.locator('#clean-reader-container').count(),0);
            assert.equal(await page.evaluate(()=>__audit.cardSnapshot.chapters.length),3);
            assert.equal(await page.evaluate(()=>FicbookCore.peekNavigationIntent().read),false);
        },{initial:'/readfic/123',body:url=>url.search?workCard():chapter(1,{navigation:false}),seed:{fic_pos_123_root:'0.65'},boundedObservers:true});
        await scenario('interrupted gestures reset on hiding without closing healthy settings or unlocking a work card',async({page})=>{
            await attachNativeTestPort(page);
            await page.evaluate(()=>__audit.openSettingsSheet());
            await page.locator('.m3-slider-native-input').dispatchEvent('pointerdown');
            assert.equal(await page.evaluate(()=>document.body.classList.contains('is-scrubbing')),true);
            await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));});
            assert.equal(await page.evaluate(()=>document.body.classList.contains('is-scrubbing')),false);
            await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));nativeReceive({type:'health',id:1});});
            await page.waitForTimeout(100);assert.equal(await page.locator('[aria-label="Настройки чтения"].open').count(),1);
            await page.evaluate(()=>FicbookCore.handleBack());
            await page.goto('https://ficbook.net/readfic/123',{waitUntil:'domcontentloaded'});await page.waitForTimeout(200);
            await page.getByRole('button',{name:'Список глав',exact:true}).click();await page.waitForTimeout(400);
            await dragCardDock(page,{distance:120,end:null});
            await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange',{bubbles:true}));});
            assert.equal(await page.locator('.m3-card-dock.is-dragging').count(),0);
            await page.evaluate(()=>Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'}));
            await attachNativeTestPort(page);await page.evaluate(()=>nativeReceive({type:'health',id:2}));await page.waitForTimeout(150);
            assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden');
            await page.getByRole('button',{name:'Список глав',exact:true}).click();
            assert.equal(await page.locator('.m3-card-dock.expanded').count(),0);
        },{body:url=>url.pathname.split('/')[3]?chapter(Number(url.pathname.split('/')[3])):workCard()});
        await scenario('home profile preserves input through recovery and supports native and browser Back',async({page})=>{
            await attachNativeTestPort(page);
            const profile=page.locator('#m3-bottom-nav a[data-tab="profile"]');
            await profile.click();await page.waitForTimeout(100);
            await page.evaluate(()=>{window.profileHistory=history.length;document.getElementById('m3-profile-sheet').insertAdjacentHTML('beforeend','<input id="profile-resume-field" value="Saved input">');nativeReceive({type:'health',id:1});});
            await page.waitForTimeout(100);assert.equal(await page.locator('#profile-resume-field').inputValue(),'Saved input');
            await page.evaluate(()=>{document.getElementById('m3-profile-sheet').remove();nativeReceive({type:'health',id:2});});
            await page.waitForFunction(()=>document.body.style.overflow==='');
            assert.equal(await page.locator('#m3-profile-scrim.open').count(),0);
            await profile.click();assert.equal(await page.locator('#m3-profile-sheet.open').count(),1);
            assert.equal(await page.evaluate(()=>history.length===profileHistory),true);
            await page.evaluate(()=>FicbookCore.handleBack());await page.waitForTimeout(100);
            assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
            await profile.click();await page.evaluate(()=>history.back());await page.waitForTimeout(250);
            assert.equal(await page.locator('#m3-profile-scrim.open').count(),0);
            assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
        },{initial:'/',body:homeBody()});
        await scenario('ordinary articles never interrupt site navigation or alter native content',async({page})=>{
            for(const target of ['/authors/a/blog','/authors/a/comments','/requests/888','/readfic/123/comments']){
                await page.goto('https://ficbook.net'+target,{waitUntil:'domcontentloaded'});await page.waitForTimeout(150);
                assert.equal(await page.locator('#m3-bottom-nav').count(),1);
                assert.equal(await page.locator('article.native-content[data-m3-compact]').count(),0);
                assert.equal(await page.locator('article.native-content [data-m3-owned]').count(),0);
                assert.equal(await page.locator('article.fanfic-inline[data-m3-compact]').count(),1);
                await page.locator('#native-content-action').click();assert.equal(await page.evaluate(()=>nativeContentActions),1);
            }
            assert.equal(await page.locator('#m3-sections-title').textContent(),'Отзывы о работе');
        },{initial:'/authors/a/blog',body:homeBody().replace('<p>Home</p>','<article class="native-content"><h3><a href="/authors/a/blog/1">Запись автора</a></h3><p>Исходный текст</p><button id="native-content-action" onclick="window.nativeContentActions=(window.nativeContentActions||0)+1">Действие сайта</button></article>'+listCard())});
        for(const searchRoute of ['/requests','/find']) await scenario('search disclosure '+searchRoute+' retains native fields, submission, validation and replacement state',async({page})=>{
            const toggle=()=>page.locator('button[data-m3-owned="disclosure"]');
            assert.equal(await toggle().count(),1);assert.equal(await toggle().getAttribute('aria-expanded'),'false');
            assert.equal(await page.locator('#native-search').isVisible(),false);
            assert.equal(await page.locator('.request-card').isVisible(),true);
            await verifyCompactSidebar(page,'#filter-results',true);
            await toggle().click();await page.locator('#native-query').fill('Гарри');await page.locator('#native-direction').check();
            await page.getByRole('button',{name:'Найти',exact:true}).click();
            assert.deepEqual(await page.evaluate(()=>nativeSubmission),{query:'Гарри',direction:true});
            assert.equal(await page.evaluate(()=>nativeInput===document.getElementById('native-query')),true);
            await page.setViewportSize({width:1200,height:800});
            await page.waitForFunction(()=>document.querySelector('[data-m3-disclosure="filters"]').dataset.m3Collapsed==='false');
            assert.equal(await toggle().isVisible(),false);
            assert.equal(await page.evaluate(()=>FicbookCore.handleBack()),false,'A visible tablet sidebar must not consume Back as a hidden disclosure');
            assert.equal(await page.locator('#native-search').isVisible(),true);
            await page.setViewportSize({width:390,height:844});
            assert.equal(await page.locator('#native-search').isVisible(),true,'Rotation must retain the mobile expanded state');
            await page.evaluate(()=>FicbookCore.handleBack());assert.equal(await page.locator('#native-search').isVisible(),false);
            await page.setViewportSize({width:1200,height:800});
            await page.waitForFunction(()=>document.querySelector('[data-m3-disclosure="filters"]').dataset.m3Collapsed==='false');
            await page.locator('#native-query').focus();assert.equal(await page.evaluate(()=>document.activeElement.id),'native-query');
            await page.setViewportSize({width:390,height:844});
            await page.waitForFunction(()=>document.activeElement.matches('[data-m3-owned="disclosure"]'));
            assert((await toggle().textContent()).includes('Гарри'));
            assert(!(await toggle().textContent()).includes('Сбросить'));
            assert(!(await toggle().textContent()).includes('Любой из выбранных'));
            await toggle().click();await page.locator('#native-query').focus();await page.keyboard.press('Escape');
            assert.equal(await toggle().getAttribute('aria-expanded'),'false');
            await page.evaluate(()=>{document.getElementById('native-query').value='';document.getElementById('native-search').requestSubmit();});
            assert.equal(await page.locator('#native-search').isVisible(),true,'Native invalid fields must be revealed before browser validation focuses them');
            await page.locator('#native-query').fill('Новое значение');
            await page.evaluate(()=>document.getElementById('native-search').replaceWith(document.getElementById('native-search').cloneNode(true)));
            await page.waitForTimeout(150);assert.equal(await toggle().getAttribute('aria-expanded'),'true');
            assert.equal(await page.locator('#native-query').inputValue(),'Новое значение');
            await toggle().evaluate(n=>n.remove());await page.waitForTimeout(150);assert.equal(await toggle().count(),1);
            await page.evaluate(()=>{dispatchEvent(new Event('pageshow'));dispatchEvent(new Event('pageshow'));});
            assert.equal(await toggle().count(),1);assert.equal(await page.evaluate(()=>window.__observerStopped),false);
            if(searchRoute==='/find') {
                await page.locator('#native-query').fill('Герой');await page.locator('#native-direction').check();
                await page.getByRole('button',{name:'Найти',exact:true}).click();
                await page.waitForURL(url=>url.pathname==='/find'&&url.searchParams.get('title')==='Герой');
                assert.equal(new URL(page.url()).searchParams.get('direction'),'on');
                assert.equal(await page.locator('button[data-m3-owned="disclosure"]').count(),1);
            }
        },{initial:searchRoute,boundedObservers:true,body:homeBody().replace('<p>Home</p>',
            '<style>.page-with-sidebar{display:grid;grid-template-columns:275px minmax(0,1fr);gap:16px}</style><div class="page-with-sidebar">'+(searchRoute==='/find'?'':'<div>')+'<form class="search-form" id="native-search" action="'+searchRoute+'" method="get"><div class="filter-group"><label><input type="checkbox" checked>Тип заявки Сбросить</label><label><input type="radio" name="fandoms_search_options" checked>Любой из выбранных</label><label for="native-query">Ключевые слова</label><input id="native-query" name="'+(searchRoute==='/find'?'title':'query')+'" required></div><div class="filter-group"><label><input id="native-direction" type="checkbox" name="direction">Джен</label></div><button type="submit">Найти</button></form>'+(searchRoute==='/find'?'':'</div>')+'<div id="filter-results">'+requestCard()+'</div></div>'+
            '<script>window.nativeInput=document.getElementById("native-query");document.getElementById("native-search").addEventListener("submit",e=>{e.preventDefault();window.nativeSubmission={query:nativeInput.value,direction:document.getElementById("native-direction").checked};});</script>')});
        await scenario('unfamiliar forms remain visible and editable without injected disclosure',async({page})=>{
            assert.equal(await page.locator('button[data-m3-owned="disclosure"]').count(),0);
            assert.equal(await page.locator('form').isVisible(),true);
            await page.getByRole('textbox',{name:'Поле сайта'}).fill('Текст');assert.equal(await page.getByRole('textbox',{name:'Поле сайта'}).inputValue(),'Текст');
        },{initial:'/requests',body:homeBody().replace('<p>Home</p>','<form class="search-form"><label>Поле сайта<input></label></form>')});
        await scenario('author disclosure preserves every native link and identifies only the current own profile',async({page})=>{
            const toggle=page.locator('button[data-m3-owned="disclosure"]');
            assert.equal(await toggle.count(),1);assert.equal(await page.locator('.sidebar-nav-list').isVisible(),false);
            assert.equal(await page.locator('#m3-bottom-nav [data-tab="profile"].is-active').count(),1);
            await verifyCompactSidebar(page,'#content');
            assert.notEqual(await page.locator('.profile-cover').evaluate(n=>getComputedStyle(n).backgroundImage),'none');
            assert.equal(await page.locator('#unchanged-sidebar').evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(' ')[0]),'275px');
            await toggle.click();assert.equal(await page.locator('.sidebar-nav-list').isVisible(),true);
            assert.equal(await page.evaluate(()=>nativeAuthorLinks.every(n=>n.isConnected)),true);
            assert.equal(await page.locator('.sidebar-nav-list a').count(),5);
            await page.evaluate(()=>{document.querySelector('.sidebar-nav-list').className='renamed-author-menu';dispatchEvent(new Event('pageshow'));});
            assert.equal(await toggle.count(),1);assert.equal(await page.locator('[data-m3-disclosure="author"]').isVisible(),true);
            await page.evaluate(()=>{document.querySelector('.renamed-author-menu').className='sidebar-nav-list';dispatchEvent(new Event('pageshow'));});
            await page.evaluate(()=>FicbookCore.handleBack());assert.equal(await page.locator('.sidebar-nav-list').isVisible(),false);
            await toggle.click();await page.locator('.sidebar-nav-list').getByRole('link',{name:'Блог',exact:true}).click();await page.waitForTimeout(200);
            assert.equal(new URL(page.url()).pathname,'/authors/a/blog');assert.equal(await page.locator('#m3-sections-title').textContent(),'Блог автора');
            await page.goto('https://ficbook.net/authors/b',{waitUntil:'domcontentloaded'});await page.waitForTimeout(150);
            assert.equal(await page.locator('#m3-bottom-nav .is-active').count(),0,'Another author must not highlight the current user profile');
        },{initial:'/authors/a',boundedObservers:true,body:u=>homeBody().replace('audit-reader','a').replace('<p>Home</p>',
            '<style>.page-with-sidebar{display:grid;grid-template-columns:275px minmax(0,1fr);gap:16px}.profile-cover{aspect-ratio:11/2;background:#ccc var(--profile-cover-image) center/cover no-repeat}</style><div class="profile-header"><div class="profile-cover" style="--profile-cover-image:url(https://assets.teinon.net/background.webp)"></div></div><div class="page-with-sidebar"><div><nav><ul class="sidebar-nav-list">'+[['','Информация'],['/blog','Блог'],['/profile/works','Работы'],['/series','Серии'],['/collections','Сборники']].map(([tail,label])=>'<li'+(u.pathname.endsWith(tail||'/a')?' class="active"':'')+'><a href="/authors/a'+tail+'#content"><div class="link-txt">'+label+'</div></a></li>').join('')+'</ul></nav></div><div id="content">Содержимое профиля</div></div><div id="unchanged-sidebar" class="page-with-sidebar"><div>Родной раздел</div><div>Родное содержимое</div></div><script>window.nativeAuthorLinks=[...document.querySelectorAll(".sidebar-nav-list a")];</script>')});
        await scenario('section names and bottom selection match auxiliary pages and FAQ anchors clear the header',async({page})=>{
            for(const [target,label,tab] of [['/requests','Заявки',null],['/questionary/gamma/search','Поиск гаммы',null],['/competitions','Конкурсы',null],['/login','Вход',null],['/collections/123','Сборники','collections']]){
                await page.goto('https://ficbook.net'+target,{waitUntil:'domcontentloaded'});await page.waitForTimeout(100);
                assert.equal(await page.locator('#m3-sections-title').textContent(),label);
                assert.equal(await page.locator('#m3-bottom-nav .is-active').count(),tab?1:0);
            }
            await page.goto('https://ficbook.net/faq',{waitUntil:'domcontentloaded'});await page.waitForTimeout(100);
            await page.getByRole('link',{name:'Ответ в FAQ',exact:true}).click();await page.waitForTimeout(100);
            const rect=await page.evaluate(()=>({target:document.getElementById('answer').getBoundingClientRect().top,header:document.getElementById('m3-top-bar').getBoundingClientRect().bottom}));
            assert(rect.target>=rect.header && rect.target<rect.header+20);
            assert.equal(await page.locator('#answer').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(42, 42, 62)');
            await page.evaluate(()=>{location.hash='author-highlight';});
            assert.equal(await page.locator('#author-highlight').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(17, 34, 51)');
        },{initial:'/faq',body:homeBody().replace('<p>Home</p>','<style>.css-highlight-target:target{background:#584845}</style><a href="#answer">Ответ в FAQ</a><div style="height:1400px"></div><div id="answer" class="css-highlight-target"><h2>Ответ</h2></div><article class="blog-post"><div id="author-highlight" class="css-highlight-target" style="background:#112233">Авторская цветная вставка</div></article><div style="height:1400px"></div>')});
        await scenario('shared dark styles keep registration and native dialog actions readable while preserving custom badges',async({page})=>{
            assert.deepEqual(await page.locator('.free-premium-block').evaluate(n=>[getComputedStyle(n).backgroundColor,getComputedStyle(n.firstElementChild).color]),['rgb(27, 27, 27)','rgb(230, 225, 229)']);
            assert.deepEqual(await page.locator('.user-badge-text').evaluate(n=>[getComputedStyle(n.parentElement).backgroundColor,getComputedStyle(n).color]),['rgb(255, 255, 255)','rgb(17, 17, 17)']);
            await page.evaluate(()=>document.querySelector('dialog').showModal());
            const button=page.getByRole('button',{name:'Подтвердить',exact:true});
            assert.deepEqual(await button.evaluate(n=>[getComputedStyle(n).backgroundColor,getComputedStyle(n).color]),['rgb(79, 55, 139)','rgb(234, 221, 255)']);
            await page.getByRole('checkbox',{name:'Запомнить'}).check();await button.click();
            assert.equal(await page.evaluate(()=>nativeDialogConfirmed),true);
            assert.equal(await page.evaluate(()=>document.querySelector('dialog').open),true);
        },{initial:'/register',body:homeBody().replace('<p>Home</p>','<style>.free-premium-block{background:#ededed}.free-premium-block .text-bold{color:#000}dialog .ds-btn-primary{background:white;color:black}</style><div class="free-premium-block"><span class="text-t3 text-bold">Подарок за регистрацию</span></div><button class="user-badge" style="background:white;--user-badge-fg:#111111"><span class="user-badge-text">Авторский бейдж</span></button><dialog class="dialog-frame-root"><section class="dialog-content"><label><input id="native-dialog-check" type="checkbox">Запомнить</label><button class="ds-btn ds-btn-primary" onclick="window.nativeDialogConfirmed=document.getElementById(\'native-dialog-check\').checked">Подтвердить</button><button class="ds-btn" onclick="this.closest(\'dialog\').close()">Закрыть</button></section></dialog>')});
        await scenario('shared semantic badges work without home or reader styles and preserve author colors',async({page})=>{
            await page.waitForFunction(()=>!document.getElementById('ficbook-m3-reader-styles'));
            assert.equal(await page.locator('#ficbook-home-cleanup').count(),0);
            const colors=await page.locator('.system-emphasis').evaluateAll(nodes=>nodes.map(n=>({id:n.id,bg:getComputedStyle(n).backgroundColor,fg:getComputedStyle(n).color,border:getComputedStyle(n).borderColor})));
            const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number);
            const luminance=s=>rgb(s).map(n=>{const x=n/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((n,x,i)=>n+x*[.2126,.7152,.0722][i],0);
            for(const color of colors){assert(Math.max(...rgb(color.bg))<90,color.id+' must use a dark surface');const a=luminance(color.bg),b=luminance(color.fg);assert((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,color.id+' must remain readable');}
            const native=colors.find(n=>n.id==='system-hot'),reader=colors.find(n=>n.id==='reader-hot');
            assert.deepEqual([native.bg,native.fg,native.border],[reader.bg,reader.fg,reader.border]);
            assert.notEqual(native.fg,colors.find(n=>n.id==='system-warning').fg);
            await page.evaluate(()=>document.getElementById('system-warning').insertAdjacentHTML('beforeend','<span id="nested-neutral" class="ds-label">Нейтральная метка</span>'));
            assert.equal(await page.locator('#nested-neutral').evaluate(n=>getComputedStyle(n).backgroundColor),colors.find(n=>n.id==='system-unknown').bg);
            await page.getByRole('button',{name:'Горячая работа',exact:true}).click();assert.equal(await page.evaluate(()=>nativeBadgeClicks),1);
            await page.evaluate(()=>{const style=document.createElement('style');style.textContent='.site-badges .ds-label.ds-label-hot{background:#ffcc00!important;color:#808080!important}';document.head.append(style);});
            assert.equal(await page.locator('#system-hot').evaluate(n=>getComputedStyle(n).backgroundColor),native.bg);
            assert.equal(await page.locator('#author-hot').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 255, 255)');
            assert.equal(await page.locator('#author-hot').evaluate(n=>getComputedStyle(n).color),'rgb(17, 17, 17)');
            assert.equal(await page.locator('#author-regular').evaluate(n=>getComputedStyle(n).borderColor),'rgb(1, 2, 3)');
            assert.equal(await page.locator('#ordinary-direction').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(18, 52, 86)');
            assert.equal(await page.locator('#reading-sup').getAttribute('data-ficbook-badge'),null);
        },{initial:'/readfic/my-work',homeSource:'',body:'<style>.ds-label,.m3-card-badge-hot,.alert{background:white;color:black}</style><div class="site-badges"><button id="system-hot" class="system-emphasis ds-label ds-label-hot" onclick="window.nativeBadgeClicks=(window.nativeBadgeClicks||0)+1">Горячая работа</button></div><span id="reader-hot" class="system-emphasis m3-card-badge m3-card-badge-hot">Горячая работа</span><span id="system-rating" class="system-emphasis ds-label ds-label-rating-R">R</span><span id="system-direction" class="system-emphasis ds-label direction-het">Гет</span><span id="system-frozen" class="system-emphasis ds-label ds-label-status-frozen">Заморожен</span><span id="system-top" class="system-emphasis ds-label ds-label-top">ТОП</span><span id="system-unknown" class="system-emphasis ds-label new-site-label">Новая метка сайта</span><div id="system-warning" class="system-emphasis alert alert-warning">Предупреждение сайта</div><div class="user-badge"><span id="author-hot" class="ds-label ds-label-hot" style="background:white;color:#111">Авторский цвет</span><span id="author-regular" class="ds-label ds-label-regular" style="border:1px solid rgb(1,2,3)">Авторская рамка</span></div><div id="ordinary-direction" class="direction-het" style="background:#123456">Обычный блок</div><sup id="reading-sup" style="background:#fc0">Горячая работа!</sup>'});
        await scenario('legacy FAQ labels keep native links and recover after text, node and theme changes',async({page})=>{
            await page.waitForFunction(()=>document.querySelectorAll('sup[data-ficbook-badge="hot"]').length===2);
            const colors=await page.locator('#legacy-work').evaluate(n=>[getComputedStyle(n).backgroundColor,getComputedStyle(n).color]);
            assert.deepEqual(colors,await page.locator('#native-hot').evaluate(n=>[getComputedStyle(n).backgroundColor,getComputedStyle(n).color]));
            assert.equal(await page.locator('#legacy-work').evaluate(n=>getComputedStyle(n).verticalAlign),'baseline');
            assert.equal(await page.locator('#footnote-sup').getAttribute('data-ficbook-badge'),null);
            assert.equal(await page.locator('#author-sup').getAttribute('data-ficbook-badge'),null);
            await page.evaluate(()=>{window.savedLegacy=document.getElementById('legacy-work');savedLegacy.removeAttribute('data-ficbook-badge');});
            await page.waitForFunction(()=>document.getElementById('legacy-work').dataset.ficbookBadge==='hot');
            await page.evaluate(()=>document.getElementById('legacy-work').firstChild.data='Горячая заявка!');
            await page.waitForFunction(()=>document.getElementById('legacy-work').dataset.ficbookBadge==='hot');
            await page.evaluate(()=>document.getElementById('legacy-work').firstChild.data='Обычная сноска');
            await page.waitForFunction(()=>!document.getElementById('legacy-work').hasAttribute('data-ficbook-badge'));
            await page.evaluate(()=>{savedLegacy.firstChild.data='Горячая работа!';document.querySelector('.blog-post').append(savedLegacy);});
            await page.waitForFunction(()=>!savedLegacy.hasAttribute('data-ficbook-badge'));
            assert.equal(await page.locator('#legacy-work').evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(255, 204, 0)');
            await page.evaluate(()=>{document.getElementById('legacy-link').append(savedLegacy);document.getElementById('ficbook-forced-dark-theme').remove();dispatchEvent(new Event('pageshow'));});
            await page.waitForFunction(()=>savedLegacy.dataset.ficbookBadge==='hot'&&!!document.getElementById('ficbook-forced-dark-theme'));
            await page.locator('#legacy-link').click();assert.equal(await page.evaluate(()=>nativeLegacyClicks),1);
            assert.equal(await page.evaluate(()=>savedLegacy===document.getElementById('legacy-work')),true);
            await page.evaluate(()=>document.querySelector('main').insertAdjacentHTML('beforeend','<sup id="late-legacy" style="background:#fc0">Горячая заявка!</sup>'));
            await page.waitForFunction(()=>document.getElementById('late-legacy').dataset.ficbookBadge==='hot');
            await page.evaluate(()=>document.querySelector('main').insertAdjacentHTML('beforeend','<span id="legacy-span" style="background:#fc0">Горячая работа!</span><mark id="legacy-mark">Горячая заявка!</mark><span id="plain-mention">Горячая работа!</span>'));
            await page.waitForFunction(()=>document.getElementById('legacy-span').dataset.ficbookBadge==='hot'&&document.getElementById('legacy-mark').dataset.ficbookBadge==='hot');
            assert.equal(await page.locator('#plain-mention').getAttribute('data-ficbook-badge'),null);
            assert.equal(await page.evaluate(()=>window.__observerStopped),false);
        },{initial:'/faq',boundedObservers:true,body:homeBody().replace('<p>Home</p>','<a id="legacy-link" href="#answer" onclick="event.preventDefault();window.nativeLegacyClicks=(window.nativeLegacyClicks||0)+1"><sup id="legacy-work" style="color:#808080;background-color:#fc0">Горячая работа!</sup></a><h2><sup id="legacy-request" style="color:#808080;background-color:#fc0">Горячая&nbsp;заявка!</sup></h2><span id="native-hot" class="ds-label ds-label-hot">Горячая работа</span><sup id="footnote-sup" style="background:#fc0">1</sup><article class="blog-post"><sup id="author-sup" style="background:#fc0">Горячая работа!</sup></article><div id="answer">Ответ</div>')});
        await scenario('resume cover survives lazy placeholders, DOM loss and transient image failures',async({page})=>{
            await page.waitForFunction(()=>document.querySelector('.m3-resume-cover img')?.naturalWidth > 0);
            await page.evaluate(()=>{
                const img=document.querySelector('article img'); img.dataset.src=img.src;
                img.src='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
            });
            await page.waitForTimeout(150);
            assert.equal(await page.evaluate(()=>FicbookCore.readReadingHistory()[0].coverUrl),'https://assets.teinon.net/cover.jpg');
            await page.locator('.m3-resume-cover img').evaluate(n=>n.remove());
            await page.waitForFunction(()=>document.querySelector('.m3-resume-cover img')?.naturalWidth > 0);
            await page.route('https://assets.teinon.net/new-cover.jpg',route=>route.abort());
            await page.locator('article img').first().evaluate(n=>{ n.dataset.src='https://assets.teinon.net/new-cover.jpg'; n.src=n.dataset.src; });
            await page.waitForFunction(()=>!!document.querySelector('.m3-resume-cover[data-failed-src] svg'));
            assert.equal(await page.evaluate(()=>FicbookCore.readReadingHistory()[0].coverUrl),'https://assets.teinon.net/new-cover.jpg');
            await page.unroute('https://assets.teinon.net/new-cover.jpg');
            await page.evaluate(()=>dispatchEvent(new Event('pageshow')));
            await page.waitForFunction(()=>document.querySelector('.m3-resume-cover img')?.naturalWidth > 0);
            assert.equal(await page.evaluate(()=>window.__observerStopped),false);
        },{initial:'/',body:homeBody().replace('<p>Home</p>',listCard()),responseFor:coverResponse,boundedObservers:true,
            seed:{fic_pos_123_2:'0.4',fic_recent_reading_v1:JSON.stringify([{ficId:'123',partId:'2',partTitle:'Part 2',updatedAt:1}])}});
        await scenario('legacy resume enriches a missing chapter title and cover without changing progress or recency',async({page,requests})=>{
            await page.waitForFunction(()=>document.querySelector('.m3-resume-text > span')?.textContent==='Part 2');
            await page.waitForFunction(()=>document.querySelector('.m3-resume-cover img')?.naturalWidth > 0);
            assert.equal(await page.locator('.m3-resume-text strong').textContent(),'Существующее название');
            assert.equal(await page.locator('.m3-resume-text small').textContent(),'60% прочитано');
            assert.equal(await page.evaluate(()=>FicbookCore.readReadingHistory()[0].updatedAt),0);
            await page.evaluate(()=>{dispatchEvent(new Event('pageshow'));dispatchEvent(new Event('pageshow'));});
            await page.waitForTimeout(100);
            assert.equal(requests.filter(r=>r.path==='/readfic/123').length,1);
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_123_2')),'0.6');
        },{initial:'/',body:u=>u.pathname==='/'?homeBody().replace('<p>Home</p>',homePromo()):
            workCard().replace('<section class="fanfic-hat"><h1 class="heading">Audit work</h1>','<h1 class="heading">Audit work</h1><section class="fanfic-hat"><fanfic-cover src-mobile="https://assets.teinon.net/cover.jpg" src-desktop="https://assets.teinon.net/desktop.jpg"></fanfic-cover>'),
            responseFor:coverResponse,seed:{fic_last_active_123:'2',fic_pos_123_2:'0.6',fic_work_metadata_v1:JSON.stringify([{ficId:'123',title:'Существующее название',coverUrl:null}])}});
        await scenario('late work cover and external work heading survive reading, home reload and resume',async({page})=>{
            await page.evaluate(()=>{
                const cover=document.createElement('div');cover.className='fanfic-hat-cover';
                const img=document.createElement('img');img.src='https://assets.teinon.net/late-cover.svg';cover.append(img);
                document.querySelector('section.fanfic-hat').append(cover);
            });
            await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fic_work_metadata_v1'))[0].coverUrl==='https://assets.teinon.net/late-cover.svg');
            await page.goto('https://ficbook.net/readfic/123/2',{waitUntil:'domcontentloaded'});
            await page.waitForTimeout(1000);await scrollToFraction(page,0.4);
            await page.waitForFunction(()=>JSON.parse(localStorage.getItem('fic_recent_reading_v1'))?.[0]?.partTitle==='Part 2');
            await page.goto('https://ficbook.net/',{waitUntil:'domcontentloaded'});
            await page.waitForFunction(()=>document.querySelector('.m3-resume-cover img')?.naturalWidth>0);
            for(let i=0;i<2;i++){
                assert.equal(await page.locator('.m3-resume-text > span').textContent(),'Part 2');
                assert.equal(await page.locator('.m3-resume-text strong').textContent(),'Audit work');
                assert.equal(await page.locator('.m3-resume-cover img').getAttribute('src'),'https://assets.teinon.net/late-cover.svg');
                if(i===0){await page.reload({waitUntil:'domcontentloaded'});await page.waitForTimeout(350);}
            }
            await page.locator('.m3-resume-card').click();await page.waitForTimeout(1000);
            assert.equal(await page.locator('.m3-part-title').textContent(),'Part 2');
            assert(Math.abs(await page.evaluate(()=>Number(localStorage.getItem('fic_pos_123_2')))-0.4)<0.03);
        },{initial:'/readfic/123',body:u=>u.pathname==='/'?homeBody().replace('<p>Home</p>',homePromo()):u.pathname==='/readfic/123'?
            workCard().replace('<section class="fanfic-hat"><h1 class="heading">Audit work</h1>','<h1 class="heading">Audit work</h1><section class="fanfic-hat">'):chapter(Number(u.pathname.split('/')[3])),responseFor:coverResponse});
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
            assert.equal(await page.locator('.m3-offline-download').count(),1);
            assert.equal(await page.locator('.m3-offline-download').isDisabled(),true);
            assert.equal((await page.locator('.m3-offline-download').textContent()).trim(),'');
            assert.equal(await page.locator('.m3-offline-download svg[aria-hidden="true"] path').count(),1);
        },{initial:'/readfic/123',body:workCard()});
        await scenario('author notes preserve formatting and safe links, expand accessibly and keep reading progress',async({page})=>{
            const notes=page.locator('.m3-card-notes-text');
            const native=await page.locator('#native-notes').textContent();
            assert.equal(await notes.textContent(),native);
            assert.equal(await notes.locator('em').textContent(),'Выделенное примечание');
            assert.equal(await notes.locator('[style],[onclick],a[href^="javascript:"]').count(),0);
            assert.equal(await notes.locator('a[href="https://ficbook.net/authors/a"]').count(),1);
            const toggle=page.getByRole('button',{name:'Раскрыть примечания',exact:true});
            assert.equal(await toggle.getAttribute('aria-expanded'),'false');
            assert.equal(await toggle.getAttribute('aria-controls'),await notes.getAttribute('id'));
            const collapsed=await notes.evaluate(n=>n.clientHeight);
            assert(collapsed<await notes.evaluate(n=>n.scrollHeight));
            await toggle.click();
            assert.equal(await page.getByRole('button',{name:'Свернуть примечания',exact:true}).getAttribute('aria-expanded'),'true');
            assert((await notes.evaluate(n=>n.clientHeight))>collapsed);
            await page.getByRole('button',{name:'Свернуть примечания',exact:true}).click();
            await notes.locator('a').last().focus();
            assert.equal(await page.getByRole('button',{name:'Свернуть примечания',exact:true}).getAttribute('aria-expanded'),'true');
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_123_2')),'0.6');
            assert.equal(await page.locator('#native-notes').textContent(),native);
            await notes.locator('a[href="https://ficbook.net/authors/a"]').click();
            await page.waitForURL('https://ficbook.net/authors/a');
        },{initial:'/readfic/123',body:workCard('<div id="native-notes" class="js-public-beta-author-comment text-preline"><p><em>Выделенное примечание</em> <a href="/authors/a">Автор</a><span style="color:red" onclick="window.notesClicked=true">Текст</span><a href="javascript:void(0)">Небезопасная ссылка</a></p>'+ '<p>Длинное примечание автора с сохранением абзацев.</p>'.repeat(30)+'<a href="/authors/b">Другой автор</a></div>'),seed:{fic_last_active_123:'2',fic_pos_123_2:'0.6'}});
        await scenario('late author notes update in place, retain expansion and support legacy and short content',async({page})=>{
            assert.equal(await page.locator('[data-m3-card-notes]').count(),0);
            await page.evaluate(()=>{window.originalCard=document.getElementById('m3-book-card-root');document.querySelector('.fanfic-hat').insertAdjacentHTML('beforeend','<div id="native-notes" class="js-public-beta-author-comment"><p>Поздние примечания</p>'+ '<p>Длинный текст автора.</p>'.repeat(30)+'</div>');});
            await page.getByRole('button',{name:'Раскрыть примечания',exact:true}).click();
            await page.evaluate(()=>document.querySelector('#native-notes p').firstChild.data='Изменённые примечания');
            await page.waitForFunction(()=>document.querySelector('.m3-card-notes-text').textContent.includes('Изменённые примечания'));
            assert.equal(await page.getByRole('button',{name:'Свернуть примечания',exact:true}).getAttribute('aria-expanded'),'true');
            assert.equal(await page.evaluate(()=>originalCard===document.getElementById('m3-book-card-root')),true);
            await page.evaluate(()=>{const n=document.getElementById('native-notes');n.className='fanfic-hat-notes';n.textContent='Короткое примечание.';});
            await page.waitForFunction(()=>document.querySelector('.m3-card-notes-text').textContent==='Короткое примечание.');
            assert.equal(await page.locator('[data-m3-card-notes] button').isVisible(),false);
            assert.equal(await page.locator('[data-m3-card-notes]').count(),1);
            await page.evaluate(()=>{dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));document.getElementById('native-notes').textContent='После возвращения';});
            await page.waitForFunction(()=>document.querySelector('.m3-card-notes-text').textContent==='После возвращения');
            await page.evaluate(()=>document.getElementById('native-notes').remove());
            await page.waitForFunction(()=>!document.querySelector('[data-m3-card-notes]'));
            assert.equal(await page.evaluate(()=>window.__observerStopped),false);
        },{initial:'/readfic/123',body:workCard()+'<div class="js-public-beta-author-comment">Примечания другой области страницы</div>',boundedObservers:true});
        await scenario('card dock preserves taps and short pulls, clamps safe area height and responds to real swipes',async({page})=>{
            await page.evaluate(()=>document.documentElement.style.setProperty('--sab','50px'));
            const menu=page.getByRole('button',{name:'Список глав',exact:true});
            await menu.click();await page.waitForTimeout(400);
            for(const distance of [0,3]) {
                const gesture=await dragCardDock(page,{distance});
                assert.equal(gesture.during.dragging,false);assert.equal(gesture.expanded,true);
                assert.equal(gesture.during.opacity,'');
            }
            const short=await dragCardDock(page,{distance:120});
            assert.equal(short.expanded,true);
            assert(Math.abs(short.before-short.during.height-120)<2);
            assert(Number(short.during.opacity)>0.3&&Number(short.during.opacity)<1);
            await page.waitForTimeout(400);
            assert.equal(await menu.getAttribute('aria-expanded'),'true');
            const collapse=await dragCardDock(page,{distance:500});
            assert.equal(collapse.expanded,false);assert(collapse.during.height>=120);
            await page.waitForTimeout(400);
            assert(Math.abs(await page.locator('.m3-card-dock').evaluate(n=>n.getBoundingClientRect().height)-120)<2);
            const flick=await dragCardDock(page,{distance:-80,duration:100});
            assert.equal(flick.expanded,true);await page.waitForTimeout(400);
            assert.equal(await page.locator('.m3-card-dock.is-dragging').count(),0);
            assert.equal(await page.locator('.m3-card-dock-scrim').getAttribute('style'),'');
            await menu.click();assert.equal(await menu.getAttribute('aria-expanded'),'false');
        },{initial:'/readfic/123',body:workCard()});
        await scenario('card dock restores cancelled gestures, survives interruptions and preserves chapter controls',async({page})=>{
            const menu=page.getByRole('button',{name:'Список глав',exact:true});
            await menu.click();await page.waitForTimeout(400);
            for(const options of [{distance:120,end:'touchcancel'},{distance:120,multi:true}]) {
                assert.equal((await dragCardDock(page,options)).expanded,true);
                await page.waitForTimeout(400);
            }
            await dragCardDock(page,{distance:120,end:null});
            await page.evaluate(()=>dispatchEvent(new Event('resize')));
            assert.equal(await menu.getAttribute('aria-expanded'),'true');
            assert.equal(await page.locator('.m3-card-dock.is-dragging').count(),0);
            await page.waitForTimeout(400);
            await dragCardDock(page,{distance:120,end:null});
            await page.evaluate(()=>{dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
            assert.equal(await menu.getAttribute('aria-expanded'),'true');
            assert.equal(await page.locator('.m3-card-dock.is-dragging').count(),0);
            await page.waitForTimeout(400);
            await page.evaluate(()=>FicbookCore.handleBack());assert.equal(await menu.getAttribute('aria-expanded'),'false');
            assert.equal((await dragCardDock(page,{distance:-120,end:'touchcancel'})).expanded,false);
            await page.waitForTimeout(400);
            await menu.click();await page.waitForTimeout(400);
            await page.locator('.m3-card-dock-chapter').nth(1).click();
            await page.waitForSelector('#clean-reader-container');
            assert.equal(new URL(page.url()).pathname,'/readfic/123/2');
        },{initial:'/readfic/123',body:url=>url.pathname.split('/')[3]?chapter(Number(url.pathname.split('/')[3])):workCard()});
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
        await scenario('home root resume to a multi-chapter index keeps styled choices and original progress',async({page})=>{
            assert.equal(await page.locator('.m3-resume-text > span').textContent(),'Сохранённое место');
            await page.locator('.m3-resume-card').click();
            await page.waitForSelector('#m3-book-card-root');
            assert.equal(new URL(page.url()).pathname,'/readfic/123');
            assert.equal(await page.locator('#ficbook-m3-reader-styles').count(),1);
            assert.equal(await page.locator('#clean-reader-container').count(),0);
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_123_root')),'0.7');
            assert.equal(await page.evaluate(()=>FicbookCore.peekNavigationIntent().read),false);
            assert.equal(await page.evaluate(()=>__audit.cardSnapshot.chaptersCountLabel),'3 главы');
            await page.getByRole('button',{name:'Список глав',exact:true}).click();
            await page.locator('.m3-card-dock-chapter').nth(1).click();
            await page.waitForSelector('#clean-reader-container');
            assert.equal(new URL(page.url()).pathname,'/readfic/123/2');
        },{initial:'/',body:url=>url.pathname==='/'?homeBody().replace('<p>Home</p>',homePromo()):url.pathname.split('/')[3]?chapter(Number(url.pathname.split('/')[3])):workCard(),seed:{fic_furthest_read_123:JSON.stringify({partId:'root',pct:0.7}),fic_pos_123_root:'0.7'}});
        await scenario('root intent selects only a saved chapter that still exists',async({page})=>{
            await page.waitForSelector('#clean-reader-container');
            assert.equal(new URL(page.url()).pathname,'/readfic/123/2');
            const pct=await page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));
            assert(Math.abs(pct-0.6)<0.025);
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_123_root')),'0.8');
        },{initial:'/readfic/123',body:url=>url.pathname.split('/')[3]?chapter(Number(url.pathname.split('/')[3])):'<script>FicbookCore.setNavigationIntent(location.href,{pct:0.8});</script>'+workCard(),seed:{fic_last_active_123:'2',fic_pos_123_2:'0.6',fic_pos_123_root:'0.8'}});
        await scenario('confirmed single-chapter index transfers root resume once without a redirect loop',async({page,requests})=>{
            await page.waitForSelector('#clean-reader-container');
            assert.equal(new URL(page.url()).pathname,'/readfic/123/1');
            const pct=await page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));
            assert(Math.abs(pct-0.65)<0.025);
            assert.equal(requests.filter(r=>r.type==='document').length,2);
        },{initial:'/readfic/123',body:url=>url.pathname.split('/')[3]?chapter(1,{navigation:false}):'<script>FicbookCore.setNavigationIntent(location.href,{pct:0.65});</script>'+workCard().replace(new RegExp('<li class="part"><a class="part-link" href="/readfic/123/[23]">.*?</li>','g'),''),seed:{fic_pos_123_1:'0.2'}});
        await scenario('missing or foreign chapter links never imply a single chapter or resume navigation',async({page})=>{
            assert.equal(await page.locator('#m3-book-card-root').count(),1);
            assert.equal(await page.evaluate(()=>__audit.cardSnapshot.chaptersCountLabel),'Не определено');
            assert.equal(await page.locator('.m3-card-dock-read-pill').getAttribute('data-read-unavailable'),'true');
            await page.locator('.m3-card-dock-read-pill').click();
            assert.equal(new URL(page.url()).pathname,'/readfic/123');
            assert.equal(await page.evaluate(()=>FicbookCore.peekNavigationIntent().read),false);
            assert.equal(await page.locator('.m3-card-dock-chapters-empty').textContent(),'Список глав пока недоступен');
        },{initial:'/readfic/123',body:'<script>FicbookCore.setNavigationIntent(location.href,{pct:0.6});</script>'+workCard().replaceAll('/readfic/123/','/readfic/999/'),seed:{fic_pos_123_root:'0.6'}});
        await scenario('late and replaced chapter lists update count, choices and read target without remounting the card',async({page})=>{
            assert.equal(await page.evaluate(()=>__audit.cardSnapshot.chaptersCountLabel),'Не определено');
            await page.evaluate(()=>{window.originalCard=document.getElementById('m3-book-card-root');});
            await page.locator('.m3-card-dock-read-pill').click();
            const list=workCard().slice(workCard().indexOf('<ul'));
            await page.waitForTimeout(2700);
            await page.evaluate(html=>document.body.insertAdjacentHTML('beforeend',html),list);
            await page.waitForFunction(()=>__audit.cardSnapshot.chapters.length===3);
            assert.equal(await page.locator('.m3-card-dock-chapter').count(),3);
            await page.evaluate(()=>document.querySelector('ul.list-of-fanfic-parts h3').firstChild.data='Новое название главы');
            await page.waitForFunction(()=>__audit.cardSnapshot.chapters[0].title==='Новое название главы');
            assert((await page.locator('.m3-card-dock-chapter').first().textContent()).includes('Новое название главы'));
            assert.equal(await page.locator('.m3-card-dock-read-pill').getAttribute('href'),'https://ficbook.net/readfic/123/1');
            assert.equal(await page.evaluate(()=>originalCard===document.getElementById('m3-book-card-root')),true);
            assert.equal(await page.locator('.m3-card-meta-key').filter({hasText:/^Главы$/}).locator('xpath=following-sibling::*[1]').textContent(),'3 главы');
            await page.evaluate(html=>document.querySelector('ul.list-of-fanfic-parts').outerHTML=html,list.replaceAll('part-link','new-part-link').replaceAll('<h3>','<span>').replaceAll('</h3>','</span>').replace(new RegExp('<li class="part"><a class="new-part-link" href="/readfic/123/3">.*?</li>','g'),''));
            await page.waitForFunction(()=>__audit.cardSnapshot.chapters.length===2);
            assert.equal(await page.locator('.m3-card-dock-chapter').count(),2);
            assert.equal(await page.evaluate(()=>window.__observerStopped),false);
            await page.locator('.m3-card-dock-read-pill').click();
            await page.waitForSelector('#clean-reader-container');
        },{initial:'/readfic/123',body:url=>url.pathname.split('/')[3]?chapter(Number(url.pathname.split('/')[3])):'<section class="fanfic-hat"><h1 class="heading">Audit work</h1></section>',boundedObservers:true});
        await scenario('chapter text arriving after the old deadline still mounts and restores resume',async({page})=>{
            await page.waitForTimeout(2800);
            await page.evaluate(html=>document.body.insertAdjacentHTML('beforeend',html),chapter(1,{navigation:false})
                .replace('<section class="chapter-info"><h1 class="heading">Audit work</h1></section>','')
                .replace('class="js-part-text"','class="pending-text"'));
            assert.equal(await page.locator('#clean-reader-container').count(),0);
            assert.equal(await page.locator('#m3-book-card-root').count(),0);
            await page.evaluate(()=>document.getElementById('content').classList.add('js-part-text'));
            await page.waitForSelector('#clean-reader-container');
            await page.waitForTimeout(300);
            assert.equal(await page.locator('#ficbook-m3-reader-styles').count(),1);
            const pct=await page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));
            assert(Math.abs(pct-0.55)<0.025);
        },{initial:'/readfic/123',body:'<script>FicbookCore.setNavigationIntent(location.href,{pct:0.55});</script><main>Загрузка</main>'});
        await scenario('styled fallback retains pending root progress when single-part text arrives later',async({page})=>{
            assert.equal(await page.locator('#m3-book-card-root').count(),1);
            await page.waitForTimeout(2700);
            await page.evaluate(html=>document.body.insertAdjacentHTML('beforeend',html),chapter(1,{navigation:false}));
            await page.waitForFunction(()=>__audit.cardSnapshot.chaptersCountLabel==='1 глава');
            assert.equal(await page.locator('.m3-card-dock-read-pill').textContent(),'Продолжить');
            assert.equal(await page.evaluate(()=>localStorage.getItem('fic_pos_123_root')),null);
            await page.route('**/readfic/123',route=>route.fulfill({contentType:'text/html',body:documentHtml(chapter(1,{navigation:false}))}));
            await page.locator('.m3-card-dock-read-pill').click();
            await page.waitForSelector('#clean-reader-container');
            await page.waitForTimeout(300);
            const pct=await page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));
            assert(Math.abs(pct-0.65)<0.025);
        },{initial:'/readfic/123',body:'<script>FicbookCore.setNavigationIntent(location.href,{pct:0.65});</script><section class="fanfic-hat"><h1 class="heading">Audit work</h1></section>'});
        for(const body of [undefined,workCard()]) await scenario('mounted '+(body?'card':'reader')+' repairs removed styles and replaced head after page return',async({page})=>{
            await page.evaluate(()=>document.getElementById('ficbook-m3-reader-styles').remove());
            await page.waitForSelector('#ficbook-m3-reader-styles',{state:'attached'});
            await page.evaluate(()=>document.head.replaceWith(document.createElement('head')));
            await page.waitForSelector('#ficbook-m3-reader-styles',{state:'attached'});
            await page.evaluate(()=>document.getElementById('ficbook-m3-reader-styles').remove());
            await page.waitForSelector('#ficbook-m3-reader-styles',{state:'attached'});
            await page.evaluate(()=>{dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));document.getElementById('ficbook-m3-reader-styles').remove();dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
            await page.waitForSelector('#ficbook-m3-reader-styles',{state:'attached'});
            assert.equal(await page.locator('#ficbook-m3-reader-styles').count(),1);
            assert.equal(await page.locator(body?'#m3-book-card-root':'#clean-reader-container').count(),1);
        },{initial:body?'/readfic/123':'/readfic/123/1',body});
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
            assert.equal(await page.locator('#content strong').textContent(),'Bold');
            assert.equal(await page.locator('#content em').textContent(),'Italic');
            assert.equal(await page.locator('#content a').evaluate(a=>a.href),'https://ficbook.net/readfic/123/2');
            await page.locator('#m3-fab').click();
            assert((await page.locator('.next-btn').getAttribute('href')).endsWith('/3'));
        },{body:url=>chapter(Number(url.pathname.split('/')[3]||1)).replace('<p>Paragraph 0','<p><strong>Bold</strong> <em>Italic</em><a href="/readfic/123/2">Link</a> Paragraph 0')});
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
                { text: 'Авторы', href: '/authors' }, { text: 'ТОП', href: '/popular-fanfics-376846' },
                { text: 'Заявки', href: '/requests' }, { text: 'Помощники', href: '/questionary/beta/search' },
                { text: 'Конкурсы', href: '/competitions' }, { text: 'Бейджи', href: '/home/badges/popular/week' }, { text: 'Помощь', href: '/faq' }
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
                await page.evaluate(value => FicbookCore.setUiScale(Number(value)), scale);
                await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
                const sizes = await measure();
                const height=scale==='2'?54:48;
                assert.equal(sizes.top, 48); assert.equal(sizes.bottom, height); assert.equal(sizes.padding, height);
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
            let count = 6;
            const titles = ['Длинное название главы с несколькими строками '.repeat(8), 'Короткая глава', 'ОченьДлинноеНазваниеБезПробелов'.repeat(10)];
            const e = await environment(browser, { responseFor: async (route, url, request) => {
                if (request.resourceType() === 'fetch' && url.pathname === '/readfic/123') {
                    await route.fulfill({ contentType: 'text/html', body: '<ul class="list-of-fanfic-parts">' + Array.from({ length: count }, (_, i) => '<li class="part"><a class="part-link" href="/readfic/123/' + (i + 1) + '"><h3>' + titles[i % titles.length] + '</h3></a><div class="part-info">31 декабря 2026, 12:16 | Отзывы: 123456789</div></li>').join('') + '</ul>' }); return true;
                }
                if (request.resourceType() === 'fetch' && url.pathname.endsWith('/2')) { await route.fulfill({ contentType: 'text/html', body: chapter(2, { navigation: false }) }); return true; }
                return false;
            } });
            tt.after(() => e.context.close());
            await e.page.locator('#m3-fab').click(); await e.page.locator('.toc-btn').click(); await e.page.waitForTimeout(100);
            assert.equal(await e.page.locator('.m3-ch-item').count(), 6); count = 7;
            await e.page.getByRole('button', { name: 'Обновить список глав', exact: true }).click(); await e.page.waitForTimeout(150);
            assert.equal(await e.page.locator('.m3-ch-item').count(), 7);
            for (const width of [320,390,900,1200]) for (const scale of [1,2]) {
                await e.page.setViewportSize({width,height:width===900?600:844});
                const layout = await e.page.evaluate(scale => {
                    document.documentElement.style.setProperty('--m3-font-scale',String(scale));
                    const list=document.querySelector('.m3-chapters-list-wrapper');
                    const rows=[...list.querySelectorAll('.m3-ch-item')].map(row=>{
                        const box=row.getBoundingClientRect(),title=row.querySelector('.m3-ch-item-title'),sub=row.querySelector('.m3-ch-item-sub');
                        const t=title.getBoundingClientRect(),s=sub.getBoundingClientRect(),ring=row.querySelector('.m3-ch-progress-wrap').getBoundingClientRect();
                        const range=document.createRange();range.selectNodeContents(title);
                        return {top:box.top,bottom:box.bottom,titleTop:t.top,titleBottom:t.bottom,subTop:s.top,subBottom:s.bottom,ringLeft:ring.left,textRight:range.getBoundingClientRect().right};
                    });
                    return {rows,scrollable:list.scrollHeight>list.clientHeight};
                },scale);
                assert(layout.scrollable,'Long chapter rows must scroll inside the sheet');
                layout.rows.forEach((row,i)=>{
                    assert(row.titleTop>=row.top && row.titleBottom<=row.subTop+1,JSON.stringify(row));
                    assert(row.subBottom<=row.bottom-7,JSON.stringify(row));
                    assert(row.textRight<=row.ringLeft-7,JSON.stringify(row));
                    if(i) assert(row.top>=layout.rows[i-1].bottom,JSON.stringify(row));
                });
            }
            await e.page.setViewportSize({width:390,height:844});
            await e.page.evaluate(()=>document.documentElement.style.setProperty('--m3-font-scale','1'));
            await e.page.locator('.m3-ch-item').nth(1).click();
            await e.page.waitForFunction(()=>document.querySelector('#content')?.getAttribute('data-audit-part')==='2');
            await e.page.locator('#m3-fab').click();
            assert.equal(await e.page.locator('.next-btn').getAttribute('href'), null);
            assert.equal(await e.page.locator('.next-btn').evaluate(node => node.classList.contains('disabled')), true);
        });
    });
}
