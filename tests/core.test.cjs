const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const dep = require('./dependencies.cjs');
const { JSDOM } = dep('jsdom');
const acorn = dep('acorn'), walk = dep('acorn-walk');
const assets = path.resolve(__dirname, '../app/src/main/assets/ficbook_extension');
function environment(browser, seed = {}) {
    const dom = new JSDOM('<!doctype html><p>Test</p>', { url: 'https://ficbook.net/readfic/123/1', runScripts: 'outside-only', pretendToBeVisual:true });
    const w = dom.window;
    const errors=[];
    dom.virtualConsole.on('jsdomError',error=>errors.push(error));
    const close=w.close.bind(w);
    w.close=()=>{close();assert.equal(errors.length,0,errors.map(error=>error.message).join('; '));};
    Object.assign(w, { fetch, TextDecoder, TextEncoder, AbortController, DOMException });
    if (browser) w.browser = browser;
    for (const [key,value] of Object.entries(seed)) w.localStorage.setItem(key,value);
    w.eval(fs.readFileSync(path.join(assets, 'vendor/purify.min.js'), 'utf8'));
    w.eval(fs.readFileSync(path.join(assets, 'ficbook_core.js'), 'utf8'));
    return { dom, w, core: w.FicbookCore };
}
// Exercise the actual downloader and sanitizer without a browser or site traffic.
async function downloadEnvironment(options = {}) {
    const messages=[],requests=[],puts=[],failures=[],listeners=[];
    const parts=options.parts || ['1','2'];
    const progress=JSON.parse(JSON.stringify(options.progress || {updated:0,values:{}}));
    const state={started:false,status:options.existing?'complete':null,token:null,progress};
    let env;
    const rootHtml=ids=>'<section class="fanfic-hat"><h1>Work</h1><span class="size">'+(options.expected || (options.single?1:ids.length))+' частей</span></section>'+
        (options.single?'<div class="title-area"><h2>Text</h2></div><div id="content" class="js-part-text"><p>Root text</p></div>':
        '<ul class="list-of-fanfic-parts">'+ids.map(id=>'<li class="part"><a class="part-link" href="/readfic/123/'+id+'"><h3>Part '+id+'</h3></a><span class="part-info">Revision '+id+'</span></li>').join('')+'</ul>');
    const manifest=()=>({id:'123',title:'Work',status:state.status,token:state.token,progress,chapters:(options.single?['root']:parts).map(id=>({id,title:'Part '+id,saved:(options.saved || []).includes(id)||puts.some(item=>item.part===id)}))});
    const native=async(action,data)=>{
        if(action==='download-control')return {lease:data.op==='acquire'?'test-lease':null,blockedMs:0,waitMs:0};
        if(action==='settings')return {value:null,updated:0};
        if(action==='pending-download')return data.work==='123' ? options.pending || {} : {};
        if(action==='work'||action==='card'){if(!state.started&&!options.existing)throw Error('Работа не загружена');return manifest();}
        if(action==='begin'){state.started=true;state.status='downloading';state.token=data.token;
            if(options.abortOnBegin){Object.defineProperty(env.w.document,'visibilityState',{configurable:true,value:'hidden'});env.w.document.dispatchEvent(new env.w.Event('visibilitychange'));}
            if(options.beginAckLost)throw Error('Приложение не ответило');return manifest();}
        if(action==='download-state')return {...manifest(),owned:state.token===data.token};
        if(action==='put'){assert.equal(data.token,state.token);puts.push(JSON.parse(JSON.stringify(data)));return manifest();}
        if(action==='finish'){assert.equal(data.token,state.token);assert(manifest().chapters.every(ch=>ch.saved));state.status='complete';if(options.finishAckLost)throw Error('Приложение не ответило');return manifest();}
        if(action==='pause'){assert.equal(data.token,state.token);state.status='paused';return {};}
        if(action==='image')return options.image || {data:''};
        if(action==='progress'){Object.assign(progress.values,data.values);progress.updated=data.updated;return progress;}
        return {};
    };
    const browser={runtime:{connectNative(){return {onMessage:{addListener(fn){listeners.push(fn);}},onDisconnect:{addListener(){}},postMessage(message){
        if(message.type==='capabilities-request'){queueMicrotask(()=>listeners.forEach(fn=>fn({type:'native-capabilities',offline:true})));return;}
        if(message.type!=='offline-request')return;messages.push(JSON.parse(JSON.stringify(message)));
        Promise.resolve().then(()=>native(message.action,message.data)).then(result=>listeners.forEach(fn=>fn({type:'offline-result',id:message.id,ok:true,result})),error=>listeners.forEach(fn=>fn({type:'offline-result',id:message.id,ok:false,error:error.message})));
    }}}}};
    env=environment(browser);const {dom,w}=env;dom.reconfigure({url:'https://ficbook.net/readfic/123'});
    if(w.document.readyState==='loading')await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}));
    w.document.body.innerHTML=options.initiallyEmpty?'':rootHtml(options.liveParts || parts);
    w.addEventListener('ficbook-download-error',event=>failures.push(event.detail));
    w.fetch=async target=>{requests.push(target);const url=new URL(target);const id=url.pathname.split('/')[3];
        const body=id?'<div class="title-area"><h2>Part '+id+'</h2></div><div id="content" class="js-part-text"><p>Text '+id+'</p>'+(options.chapterExtra || '')+'</div>'+(options.notes || ''):rootHtml(parts);
        const response=new Response(body,{headers:{'Content-Type':'text/html'}});Object.defineProperty(response,'url',{value:target});return response;
    };
    w.eval(fs.readFileSync(path.join(assets,'ficbook_downloads.js'),'utf8'));
    w.FicbookDownloads.setParser(doc=>({title:doc.querySelector('h1')?.textContent || 'Work',coverUrl:null,summaryHtml:'',metaRows:['Размер: '+doc.querySelector('.size')?.textContent],
        chapters:[...doc.querySelectorAll('.list-of-fanfic-parts li')].map(node=>({partId:new URL(node.querySelector('a').getAttribute('href'),'https://ficbook.net').pathname.split('/')[3],title:node.querySelector('h3').textContent,info:node.querySelector('.part-info').textContent}))}));
    return {...env,messages,requests,puts,failures,state,rootHtml,ready:()=>listeners.forEach(fn=>fn({type:'native-capabilities',offline:true}))};
}
test('local screens mount only after reader assets and release presentation on success or failure', async t => {
    const { chapter, workCard }=require('./browser-helpers.cjs');
    const waitFor=async check=>{const until=Date.now()+4000;while(!check()){assert(Date.now()<until,'Local screen did not settle');await new Promise(resolve=>setTimeout(resolve,10));}};
    for (const mode of ['reader','card','script-error','missing-chapter']) await t.test(mode,async()=>{
        const dom=new JSDOM(fs.readFileSync(path.join(assets,'offline.html'),'utf8'),{
            url:'https://ficbook.net/offline.html?native=test&ficId=123'+(mode==='card'?'&view=card':'&partId=1'),
            runScripts:'outside-only',pretendToBeVisual:true
        });
        const w=dom.window, messages=[], scripts=[], errors=[];
        let releaseHold; const holdGate=new Promise(resolve=>{releaseHold=resolve;});
        dom.virtualConsole.on('jsdomError',error=>{if(error.type!=='css-parsing')errors.push(error.message);});
        Object.assign(w,{TextEncoder,TextDecoder,AbortController,DOMException,fetch}); w.scrollTo=()=>{};
        // JSDOM has no layout engine; supply the Range geometry used by anchor capture.
        w.Range.prototype.getBoundingClientRect=()=>({x:0,y:0,top:0,left:0,right:0,bottom:0,width:0,height:0});
        w.eval(fs.readFileSync(path.join(assets,'vendor/purify.min.js'),'utf8'));
        w.eval(fs.readFileSync(path.join(assets,'ficbook_core.js'),'utf8'));
        const work={id:'123',title:'Saved work',cover:'',status:'complete',saved:2,progress:{updated:0,values:{}},
            chapters:[{id:'1',title:'Part 1',saved:true},{id:'2',title:'Part 2',saved:true}],
            card:{version:1,title:'Saved work',summaryHtml:'<b>Saved description</b>',metaRows:['Рейтинг: G'],tags:[]}};
        w.FicbookCore=Object.freeze({...w.FicbookCore,offlineAvailable:()=>true,requestNative:async(action,data)=>{
            messages.push({action,data});
            if(action==='work')return structuredClone(work);
            if(action==='chapter'){if(mode==='missing-chapter')throw Error('Эта глава ещё не скачана');return {...structuredClone(work),part:data.part,html:chapter(Number(data.part))};}
            if(action==='presentation-hold'){await holdGate;return {ticket:7};}
            if(action==='settings')return {value:null,updated:0};
            if(action==='network-state')return {online:false};
            return {};
        }});
        w.eval(fs.readFileSync(path.join(assets,'ficbook_downloads.js'),'utf8'));
        const append=w.document.head.appendChild.bind(w.document.head);
        w.document.head.appendChild=node=>{const result=append(node);if(node.tagName==='SCRIPT'&&node.src)scripts.push(node);return result;};
        try {
            if(w.document.readyState==='loading')await new Promise(resolve=>w.addEventListener('load',resolve,{once:true}));
            w.eval(fs.readFileSync(path.join(assets,'ficbook_offline_page.js'),'utf8'));
            await waitFor(()=>scripts.length===1);
            assert.equal(w.FicbookOffline.sourceReady(),false);
            assert.equal(w.document.querySelector('#content,#m3-book-card-root'),null);
            if(mode==='script-error')scripts[0].onerror();
            else {
                w.eval(fs.readFileSync(path.join(assets,'ficbook_progress.js'),'utf8'));scripts[0].onload();
                await waitFor(()=>scripts.length===2);
                assert.equal(w.document.querySelector('#content'),null);
                const readerSource=fs.readFileSync(path.join(assets,'ficbook_reader.js'),'utf8')
                    .replaceAll('globalThis.FicbookDownloads?.setParser(extractWorkInfo);','window.__localNavigate=navigateToChapter;globalThis.FicbookDownloads?.setParser(extractWorkInfo);')
                    .replace('} catch(e) { const s','} catch(e) { window.__startupError=String(e.stack); const s');
                w.eval(readerSource);
                assert.equal(w.__startupError,undefined);
                assert.equal(w.FicbookOffline.sourceReady(),false);
                assert(w.document.getElementById('m3-anti-fouc-shield'));
                scripts[1].onload();
            }
            await waitFor(()=>messages.some(message=>message.action==='presentation-ready'));
            assert.equal(w.document.documentElement.hasAttribute('data-offline-pending'),false);
            assert.equal(w.document.getElementById('m3-anti-fouc-shield'),null);
            if(mode==='reader') {
                const oldContent=w.document.querySelector('#clean-reader-container #content'); assert(oldContent);
                const next=new URL(w.location.href); next.searchParams.set('partId','2');
                const navigation=w.__localNavigate(next.href);
                await waitFor(()=>messages.some(message=>message.action==='presentation-hold'));
                assert.equal(w.document.querySelector('#content'),oldContent);
                assert.notEqual(w.document.querySelector('#clean-reader-container').style.opacity,'0.3');
                releaseHold(); await navigation;
                await waitFor(()=>messages.some(message=>message.action==='presentation-ready'&&message.data.ticket===7));
                assert.equal(new URL(w.location.href).searchParams.get('partId'),'2');
                assert.notEqual(w.document.querySelector('#content'),oldContent);
                assert.equal(w.document.querySelector('#clean-reader-container').style.opacity,'1');
            }
            else if(mode==='card')assert.match(w.document.querySelector('#m3-book-card-root').textContent,/Saved description/);
            else {assert(w.document.querySelector('.offline-error'));assert(w.document.querySelector('button'));}
            assert.equal(messages.filter(message=>message.action==='online').length,0);
            assert.deepEqual(errors,[]);
        } finally {releaseHold();w.close();}
    });
});
test('icon feedback clears on release, cancellation and navigation without taking over clicks', () => {
    const {w}=environment();
    try {
        w.document.body.innerHTML='<button class="m3-fab"><svg></svg></button><button disabled class="m3-card-top-bar-btn"></button><button id="native">Native action</button>';
        const button=w.document.querySelector('.m3-fab'), svg=button.firstChild;
        const press=(target,id)=>{const event=new w.MouseEvent('pointerdown',{bubbles:true,button:0,cancelable:true});if(id!==undefined)Object.defineProperty(event,'pointerId',{value:id});assert.equal(target.dispatchEvent(event),true);};
        for(const event of ['pointerup','pointercancel','lostpointercapture','pointerleave']) {
            press(svg);assert(button.hasAttribute('data-m3-icon-pressed'));
            button.dispatchEvent(new w.Event(event,{bubbles:true}));assert(!button.hasAttribute('data-m3-icon-pressed'));
        }
        for(const event of ['blur','pagehide','popstate']) {press(svg);w.dispatchEvent(new w.Event(event));assert(!button.hasAttribute('data-m3-icon-pressed'));}
        press(svg);w.document.getElementById('native').dispatchEvent(new w.Event('lostpointercapture',{bubbles:true}));
        assert(button.hasAttribute('data-m3-icon-pressed'),'A different control must not release this press');
        button.getBoundingClientRect=()=>({left:0,right:40,top:0,bottom:40});
        press(svg);button.dispatchEvent(new w.MouseEvent('pointerleave',{clientX:20,clientY:20}));assert(button.hasAttribute('data-m3-icon-pressed'));
        button.dispatchEvent(new w.MouseEvent('pointerleave',{clientX:-1,clientY:20}));assert(!button.hasAttribute('data-m3-icon-pressed'));
        press(svg,7);const otherUp=new w.Event('pointerup',{bubbles:true});Object.defineProperty(otherUp,'pointerId',{value:8});button.dispatchEvent(otherUp);
        assert(button.hasAttribute('data-m3-icon-pressed'),'Another pointer must not release the active press');
        press(svg);Object.defineProperty(w.document,'visibilityState',{configurable:true,value:'hidden'});
        w.document.dispatchEvent(new w.Event('visibilitychange'));assert(!button.hasAttribute('data-m3-icon-pressed'));
        press(w.document.querySelector('[disabled]'));press(w.document.getElementById('native'));
        assert.equal(w.document.querySelector('[data-m3-icon-pressed]'),null);
        let clicks=0;button.addEventListener('click',()=>clicks++);press(svg);button.dispatchEvent(new w.MouseEvent('pointerup',{bubbles:true}));button.click();assert.equal(clicks,1);
    } finally {w.close();}
});
test('footnotes preserve braces and escaped quotes without executing page code', () => {
    const { dom,w,core } = environment();
    try {
        const expected = {fn_1:'Сноска {текст} с "кавычками"',fn_2:'Вторая сноска } {',ignored:{nested:'object'}};
        const doc = w.document.implementation.createHTMLDocument('');
        const malformed = doc.createElement('script'); malformed.textContent = 'const textFootnotes = {broken};'; doc.body.appendChild(malformed);
        const script = doc.createElement('script'); script.textContent = 'let textFootnotes = ' + JSON.stringify(expected) + '; globalThis.executedFootnoteScript = true;'; doc.body.appendChild(script);
        assert.deepEqual(JSON.parse(JSON.stringify(core.footnoteData(doc))),{fn_1:expected.fn_1,fn_2:expected.fn_2});
        assert.equal(w.executedFootnoteScript,undefined);
        script.textContent = 'const textFootnotes = {unfinished'; assert.deepEqual(JSON.parse(JSON.stringify(core.footnoteData(doc))),{});
    } finally { dom.window.close(); }
});
test('one route classifier handles work/chapter IDs and excludes service paths', () => {
    const { dom, core } = environment();
    for (const value of ['/readfic/123', '/readfic/my-work', '/readfic/0196ed0b-bec4-75cd-b2fe-b86c627881bd', '/readfic/my-work/123', '/readfic/123/456/']) assert(core.readRoute(value), value);
    for (const value of ['/', '/login', '/readfic/123/comments', '/readfic/123/download', '/readfic/123/456/comments', '/readfic/']) assert.equal(core.readRoute(value), null, value);
    dom.reconfigure({url:'moz-extension://installed-reader/offline.html?native=private-token'});
    assert.equal(dom.window.location.origin,'null');
    dom.window.eval(fs.readFileSync(path.join(assets,'ficbook_offline_page.js'),'utf8'));
    const offline=dom.window.FicbookOffline;
    assert.equal(offline.resolve('https://ficbook.net/readfic/123/456#note'),'moz-extension://installed-reader/offline.html?native=private-token&ficId=123&partId=456#note');
    assert.equal(offline.resolve('https://ficbook.net/readfic/123'),'moz-extension://installed-reader/offline.html?native=private-token&ficId=123');
    assert.equal(offline.route('moz-extension://installed-reader/offline.html?ficId=123').ficId,'123');
    assert.equal(offline.route('moz-extension://other-reader/offline.html?ficId=123'),null);
    assert.equal(offline.route('moz-extension://installed-reader/other.html?ficId=123'),null);
    assert.equal(offline.resolve('javascript:alert(1)'),null);
    assert.equal(offline.resolve('https://user@ficbook.net/readfic/123'),null);
    dom.window.close();
});

test('recent reading uses live progress, survives reset, and never writes position or anchor keys', () => {
    const { dom, w, core } = environment();
    w.localStorage.setItem('fic_pos_123_1', '0.6');
    w.localStorage.setItem('fic_anchor_123_1', 'original-anchor');
    core.rememberWork({ ficId:'123', title:'Название', coverUrl:'javascript:alert(1)' });
    core.recordReading({ ficId:'123', partId:'1', partTitle:'Глава 1' });
    let items = core.readReadingHistory();
    assert.equal(items[0].title, 'Название'); assert.equal(items[0].pct, 0.6); assert.equal(items[0].coverUrl, null);
    w.localStorage.setItem('fic_pos_123_1', '0.8');
    assert.equal(core.readReadingHistory()[0].pct, 0.8);
    assert.equal(w.localStorage.getItem('fic_anchor_123_1'), 'original-anchor');
    w.localStorage.removeItem('fic_pos_123_1'); assert.equal(core.readReadingHistory().length, 0);
    dom.window.close();
});

test('legacy saved works follow recent timestamps and invalid history cannot create resume links', () => {
    const { dom, w, core } = environment();
    w.localStorage.setItem('fic_last_active_legacy', 'root'); w.localStorage.setItem('fic_pos_legacy_root', '0.3');
    w.localStorage.setItem('fic_furthest_read_old', JSON.stringify({partId:'2', pct:0.9})); w.localStorage.setItem('fic_pos_old_2', '0.4');
    w.localStorage.setItem('fic_pos_123_1', '0.5'); core.recordReading({ficId:'123', partId:'1'});
    assert.deepEqual(Array.from(core.readReadingHistory(), x => x.ficId), ['123','legacy','old']);
    assert.equal(core.recordReading({ficId:'123/evil', partId:'1'}), false);
    assert.equal(core.recordReading({ficId:'123', partId:'comments'}), false);
    w.localStorage.setItem('fic_recent_reading_v1', JSON.stringify([null, {ficId:'123', partId:'1', updatedAt:Date.now()+99999}, {ficId:'../evil',partId:'root',updatedAt:1}]));
    assert.equal(core.readReadingHistory().length, 2);
    for (const value of ['', 'NaN', '-1', '2']) { w.localStorage.setItem('fic_pos_legacy_root', value); assert(!core.readReadingHistory().some(x => x.ficId === 'legacy')); }
    dom.window.close();
});

test('reading metadata preserves real covers and chapter titles through incomplete updates', () => {
    const { dom, w, core } = environment();
    w.localStorage.setItem('fic_pos_123_1', '0.6');
    core.rememberWork({ficId:'123',title:'Работа',coverUrl:'https://cdn.example/cover.jpg'});
    core.rememberWork({ficId:'123',title:'Работа',coverUrl:'data:image/gif;base64,placeholder'});
    core.rememberWork({ficId:'123',coverUrl:'javascript:alert(1)'});
    core.recordReading({ficId:'123',partId:'1'});
    core.recordReading({ficId:'123',partId:'1',partTitle:'Первая глава'});
    core.recordReading({ficId:'123',partId:'1'});
    let item = core.readReadingHistory()[0];
    assert.equal(item.partTitle, 'Первая глава');
    assert.equal(item.coverUrl, 'https://cdn.example/cover.jpg');
    const timestamp = item.updatedAt;
    assert(core.rememberChapterTitle({ficId:'123',partId:'1',partTitle:'Уточнённое название'}));
    item = core.readReadingHistory()[0];
    assert.equal(item.partTitle, 'Уточнённое название'); assert.equal(item.updatedAt, timestamp);
    assert.equal(w.localStorage.getItem('fic_pos_123_1'), '0.6');
    for (let i=0;i<50;i++) core.rememberWork({ficId:'other-'+i,title:'Другая работа'});
    assert.equal(core.readReadingHistory()[0].coverUrl, 'https://cdn.example/cover.jpg', 'Browsing new cards must not evict a recently read cover');
    w.localStorage.setItem('fic_pos_123_2', '0.2'); core.recordReading({ficId:'123',partId:'2'});
    assert.equal(core.readReadingHistory()[0].partTitle, '');
    assert.equal(core.rememberChapterTitle({ficId:'123',partId:'1',partTitle:'Запоздавший ответ'}), false);
    dom.window.close();
});

test('cover extraction resolves lazy and responsive images against their source document', () => {
    const { dom, core } = environment();
    const doc = core.parseHtml('<picture><source srcset="/picture.webp 1x"><img src="data:image/gif;base64,placeholder" data-src="/lazy.webp"></picture>', 'https://ficbook.net/readfic/work');
    const img = doc.querySelector('img');
    assert.equal(core.imageUrl(img), 'https://ficbook.net/lazy.webp');
    img.removeAttribute('data-src'); img.setAttribute('srcset', '/small.webp 1x, /large.webp 2x');
    assert.equal(core.imageUrl(img), 'https://ficbook.net/large.webp');
    img.removeAttribute('srcset'); assert.equal(core.imageUrl(img), 'https://ficbook.net/picture.webp');
    doc.querySelector('source').remove(); assert.equal(core.imageUrl(img), null);
    img.setAttribute('srcset', 'data:image/gif;base64,placeholder 1x'); assert.equal(core.imageUrl(img), null);
    const serverDoc = core.parseHtml('<section class="fanfic-hat"><fanfic-cover src-mobile="/mobile.webp" src-desktop="/desktop.webp"></fanfic-cover></section>', 'https://ficbook.net/readfic/work');
    assert.equal(core.workCoverUrl(serverDoc), 'https://ficbook.net/mobile.webp');
    dom.window.close();
});

test('reading metadata and history are bounded and tolerate unavailable storage', () => {
    const { dom, w, core } = environment();
    for(let i=0;i<60;i++) {
        core.rememberWork({ficId:String(i),title:'Работа '+i});
        w.localStorage.setItem('fic_pos_'+i+'_1', '0.2'); core.recordReading({ficId:String(i),partId:'1'});
    }
    assert.equal(JSON.parse(w.localStorage.getItem('fic_work_metadata_v1')).length,40);
    assert.equal(core.readReadingHistory().length,20);
    Object.defineProperty(w, 'localStorage', { configurable:true, get(){ throw new Error('Blocked'); } });
    assert.equal(core.recordReading({ficId:'123',partId:'1'}),false);
    assert.equal(core.rememberWork({ficId:'123',title:'Test'}),false);
    assert.equal(core.readReadingHistory().length,0); dom.window.close();
});
test('URLs resolve against source URL and reject executable schemes/credentials', () => {
    const { dom, core } = environment();
    assert.equal(core.httpUrl('//cdn.example/avatar.jpg'), 'https://cdn.example/avatar.jpg');
    assert.equal(core.httpUrl('2', 'https://ficbook.net/readfic/123/1'), 'https://ficbook.net/readfic/123/2');
    for (const value of ['javascript:alert(1)', 'data:text/html,hello', 'https://user:pass@ficbook.net/']) assert.equal(core.httpUrl(value), null);
    assert(core.ficbookUrl('https://FICBOOK.NET/readfic/123'));
    assert.equal(core.ficbookUrl('https://ficbook.net.evil.example/'), null);
    dom.window.close();
});
test('navigation handoff is bound to chapter, expires and is consumed once', () => {
    const { dom, core, w } = environment();
    core.setNavigationIntent('/readfic/123/1', { pct: 0.8 });
    assert.equal(core.peekNavigationIntent().pct, 0.8);
    assert.equal(core.consumeNavigationIntent().read, true);
    assert.equal(core.consumeNavigationIntent().read, false);
    core.setNavigationIntent('/readfic/123/2', { fresh: true });
    assert.equal(core.peekNavigationIntent().read, false);
    const record = { version: 2, ficId: '123', partId: '1', read: true, createdAt: Date.now() - 6 * 60 * 1000, pct: 0.8 };
    w.sessionStorage.setItem('fic_navigation_v2', JSON.stringify(record));
    assert.equal(core.peekNavigationIntent().read, false);
    dom.window.close();
});
test('legacy resume migrates but new handoff clears unbound flags', () => {
    const { dom, core, w } = environment();
    w.sessionStorage.setItem('fic_nav_pending_pos', '0.6');
    assert.equal(core.consumeNavigationIntent().pct, 0.6);
    assert.equal(w.sessionStorage.getItem('fic_nav_pending_pos'), null);
    core.setNavigationIntent('/readfic/123/1', { fresh: true });
    assert.equal(core.consumeNavigationIntent().fresh, true);
    dom.window.close();
});
test('sanitizer retains formatting but rejects control-character URLs, SVG and handlers', () => {
    const { dom, core, w } = environment();
    const value = '<p><strong>Text</strong><em>Italic</em><a href="java&#x09;script:alert(1)" onclick="alert(2)">link</a><a href="java&#10;script:alert(1)">bad</a><svg><a xlink:href="javascript:alert(3)">bad</a></svg><iframe srcdoc="bad"></iframe><span style="position:fixed">safe</span><a href="/readfic/123/2">Safe link</a></p>';
    const d = new w.DOMParser().parseFromString(core.sanitizeHtml(value), 'text/html');
    assert.equal(d.querySelector('strong').textContent, 'Text');
    assert.equal(d.querySelector('em').textContent, 'Italic');
    assert.equal(d.querySelector('a[href]').getAttribute('href'), '/readfic/123/2');
    assert.equal(d.querySelectorAll('a:not([href])').length, 2);
    assert.equal(d.querySelector('a').getAttribute('href'), null);
    assert.equal(d.querySelector('[onclick], [style], svg, iframe'), null);
    assert.equal(core.sanitizeHtml('<img src=x onerror=alert(1)>').includes('onerror'), false);
    w.eval(fs.readFileSync(path.join(assets,'ficbook_downloads.js'),'utf8'));
    const card=w.FicbookDownloads.cardSnapshot({title:'Работа',author:{name:'Автор',href:'javascript:alert(1)'},summaryHtml:value+'<img src="https://evil.invalid/pixel">',tags:[null,{name:'Метка',href:'https://ficbook.net/tags/123'}]});
    assert.equal(card.author.href,null);assert.equal(card.tags.length,1);
    assert(card.summaryHtml.includes('<strong>Text</strong>'));assert(!card.summaryHtml.includes('<img'));assert(!card.summaryHtml.includes('onclick'));
    dom.window.close();
});
test('count parser handles grouping and suffixes', () => {
    const { dom, core } = environment();
    for (const [text, value] of [['Нравится 1 234', 1234], ['1\u202f234', 1234], ['1,2k', 1200], ['0', 0], ['12+', 12], ['нет', null]]) assert.equal(core.parseCount(text), value);
    dom.window.close();
});
test('native Back protocol ignores malformed messages and closes only the top UI', () => {
    let listener;
    const messages = [];
    const port = { onMessage: { addListener(fn) { listener = fn; } }, onDisconnect: { addListener() {} }, postMessage(m) { messages.push(m); } };
    const { dom, core, w } = environment({ runtime: { connectNative: () => port } });
    assert.equal(messages[0].type,'capabilities-request');messages.length=0;
    Object.defineProperty(w.document, 'visibilityState', { value: 'visible' });
    let closes = 0;
    const remove = core.registerBackHandler(() => { closes++; return true; });
    listener({ type: 'back', id: -1 }); listener({ type: 'install', id: 1 }); assert.equal(messages.length, 0);
    listener({ type: 'back', id: 1 }); assert.equal(closes, 1); assert.equal(messages[0].handled, true);
    remove(); listener({ type: 'back', id: 2 }); assert.equal(messages[1].handled, false);
    dom.window.close();
});
test('native health and homepage checks validate IDs without consuming Back', () => {
    let receive;
    const messages=[];
    const port={onMessage:{addListener(fn){receive=fn;}},onDisconnect:{addListener(){}},postMessage(m){messages.push(m);}};
    const {dom,core,w}=environment({runtime:{connectNative:()=>port}});
    assert.equal(messages[0].type,'capabilities-request');messages.length=0;
    let visible=true,resumes=0,backs=0;
    Object.defineProperty(w.document,'visibilityState',{get:()=>visible?'visible':'hidden'});
    w.addEventListener('ficbook-native-resume',()=>resumes++);
    core.registerBackHandler(()=>{backs++;return true;});
    receive({type:'health',id:0});receive({type:'health',id:'1'});assert.equal(messages.length,0);
    receive({type:'health',id:1});assert.equal(messages[0].type,'health-result');assert.equal(messages[0].healthy,true);
    assert.equal(resumes,1);assert.equal(backs,0);
    visible=false;receive({type:'health',id:2});assert.equal(messages[1].healthy,false);assert.equal(resumes,1);
    visible=true;receive({type:'back',id:3});assert.equal(backs,1);assert.equal(messages[2].type,'back-result');
    w.history.replaceState(null,'','/');Object.defineProperty(w.document,'readyState',{value:'complete',configurable:true});
    w.document.body.innerHTML='<div class="top-bar"></div><div id="m3-top-bar"></div><nav id="m3-bottom-nav"></nav><main>Главная</main>';
    assert.equal(core.homeState(),'loading','Navigation alone is not proof that styles and cleanup are ready');
    w.FicbookHome={prepare:()=>true};
    receive({type:'home-state-request',id:4});assert.equal(messages[3].type,'home-state-result');assert.equal(messages[3].state,'ready');
    w.document.body.innerHTML='<h1>Проверка доступа</h1><form id="challenge-form"></form>';
    receive({type:'home-state-request',id:5});assert.equal(messages[4].state,'challenge');
    w.document.body.innerHTML='<h1>503 Service unavailable</h1>';
    receive({type:'home-state-request',id:6});assert.equal(messages[5].state,'error');
    w.document.body.innerHTML='<div class="top-bar"></div><div id="m3-top-bar"></div><nav id="m3-bottom-nav"></nav><main><h1>Доступ запрещён</h1></main>';
    assert.equal(core.homeState(),'error');w.document.querySelector('h1').textContent='Страница не найдена';assert.equal(core.homeState(),'error');
    w.document.body.innerHTML='';receive({type:'home-state-request',id:7});assert.equal(messages[6].state,'loading');
    w.history.replaceState(null,'','/login');w.document.body.innerHTML='<div class="top-bar"></div><div id="m3-top-bar"></div><nav id="m3-bottom-nav"></nav><main><form>Вход на сайт</form></main>';
    receive({type:'home-state-request',id:8});assert.equal(messages[7].state,'ready');
    receive({type:'home-state-request',id:'9'});assert.equal(messages.length,8);assert.equal(backs,1);
    dom.window.close();
});
test('native connection retries are bounded and can recover on foreground return', async () => {
    const ports=[];let drop=true;
    const browser={runtime:{connectNative(){
        const p={onMessage:{addListener(){}},onDisconnect:{addListener(fn){queueMicrotask(()=>{if(drop)fn();});}},postMessage(){}};
        ports.push(p);return p;
    }}};
    const {dom,w}=environment(browser);
    Object.defineProperty(w.document,'visibilityState',{value:'visible'});
    await new Promise(resolve=>setTimeout(resolve,1100));
    // JSDOM also emits its initial pageshow, which starts a new retry epoch.
    assert(ports.length>=3 && ports.length<=4);
    const completed=ports.length;
    await new Promise(resolve=>setTimeout(resolve,300));assert.equal(ports.length,completed);
    drop=false;w.document.dispatchEvent(new w.Event('visibilitychange'));
    assert.equal(ports.length,completed+1);
    w.dispatchEvent(new w.Event('pageshow'));assert.equal(ports.length,completed+1);
    dom.window.close();
});
test('blocked storage getters do not break navigation intent or storage helpers', () => {
    const { dom, w, core } = environment();
    for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(w, name, {
        configurable: true, get() { throw new w.DOMException('Blocked', 'SecurityError'); }
    });
    assert.equal(core.storage('localStorage'), null);
    assert.equal(core.setNavigationIntent('/readfic/123/1'), false);
    assert.equal(core.consumeNavigationIntent().read, false);
    assert.equal(core.jsonRead(core.storage('sessionStorage'), 'key'), null);
    dom.window.close();
});
test('native Back reconnects on page restore and ignores messages from the disconnected port', () => {
    const ports = [];
    const browser = { runtime: { connectNative() {
        const port = { messages: [], onMessage: { addListener(fn) { port.receive = fn; } },
            onDisconnect: { addListener(fn) { port.disconnect = fn; } }, postMessage(message) { port.messages.push(message); } };
        ports.push(port); return port;
    } } };
    const { dom, core, w } = environment(browser);
    Object.defineProperty(w.document, 'visibilityState', { value: 'visible' });
    let handled = 0;
    core.registerBackHandler(() => { handled++; return true; });
    ports[0].disconnect(); w.dispatchEvent(new w.Event('pageshow'));
    assert.equal(ports.length, 2);
    ports[0].receive({ type: 'back', id: 1 }); assert.equal(handled, 0);
    ports[1].receive({ type: 'back', id: 2 }); assert.equal(handled, 1);
    assert.equal(ports[1].messages[0].type,'capabilities-request');
    assert.equal(ports[1].messages.find(message=>message.type==='back-result').handled, true);
    w.dispatchEvent(new w.Event('pageshow')); assert.equal(ports.length, 2);
    dom.window.close();
});
test('persisted settings normalize types, enums and range without losing valid fields', () => {
    const { dom, w } = environment();
    const source = fs.readFileSync(path.join(assets, 'ficbook_reader.js'), 'utf8');
    const ast = acorn.parse(source, { ecmaVersion: 'latest' });
    const names = ['DEFAULT_THEME_COLORS', 'FONTS', 'ALIGNMENTS', 'READING_MODES', 'READER_LIMITS', 'DEFAULT_SETTINGS', 'STORAGE_KEYS', 'SettingsManager'];
    const nodes = {};
    walk.simple(ast, { VariableDeclaration(n) { for (const d of n.declarations) if (names.includes(d.id.name)) nodes[d.id.name] = n; }, ClassDeclaration(n) { if (names.includes(n.id.name)) nodes[n.id.name] = n; } });
    const declarations = names.map(name => source.slice(nodes[name].start, nodes[name].end)).join('\n');
    w.localStorage.setItem('ficbook_m3_settings', JSON.stringify({ fontFamily: 123, lineHeight: '1.7', fontSize: 999, customBg: '#abc', readingMode: 'bad' }));
    w.eval(declarations + '\nglobalThis.makeSettings = () => new SettingsManager();');
    const settings = w.makeSettings();
    assert.equal(typeof settings.get('fontFamily'), 'string'); assert.equal(settings.get('lineHeight'), 1.7);
    assert.equal(settings.get('fontSize'), 36); assert.equal(settings.get('customBg'), '#abc'); assert.equal(settings.get('readingMode'), 'scroll');
    settings.set('readingMode', 'paged'); assert.equal(settings.get('readingMode'), 'paged');
    dom.window.close();
});
test('HTTP deadline covers response body and cancellation, not only headers', async () => {
    const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.write('<p>'); });
    const sockets = new Set(); server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const { dom, core, w } = environment();
    try {
        await assert.rejects(core.fetchHtml('http://127.0.0.1:' + server.address().port + '/', { timeoutMs: 100 }), error => ['TimeoutError', 'AbortError'].includes(error.name));
        const controller = new AbortController();
        const request = core.fetchHtml('http://127.0.0.1:' + server.address().port + '/', { signal: controller.signal });
        setTimeout(() => controller.abort(), 30);
        await assert.rejects(request, error => error.name === 'AbortError');
        const options=[];w.fetch=async(url,value)=>{options.push(value);return new Response('<p>Saved text</p>',{headers:{'Content-Type':'text/html'}});};
        await core.fetchHtml('https://ficbook.net/readfic/123');assert.equal(options.at(-1).credentials,'same-origin');
        w.FicbookDownloadWorker=true;
        await core.fetchHtml('https://ficbook.net/readfic/123',{allowRedirects:false,allowCache:false});assert.equal(options.at(-1).credentials,'include');assert.equal(options.at(-1).redirect,'error');assert.equal(options.at(-1).cache,'no-store');
        await core.fetchHtml('https://other.test/page');assert.equal(options.at(-1).credentials,'same-origin','The worker must not include credentials on unrelated origins');
    } finally { dom.window.close(); sockets.forEach(socket => socket.destroy()); await new Promise(resolve => server.close(resolve)); }
});
test('download lifecycle preserves completeness, progress and ownership without a browser',async t=>{
    async function scenario(name,options,check,update=false){await t.test(name,async()=>{const e=await downloadEnvironment(options);try{await e.w.FicbookDownloads.download('123',update);await check(e);}finally{e.w.close();}});}
    await scenario('uses the complete server index instead of a partial live card',{parts:['1','2','3'],liveParts:['1']},e=>{
        assert.equal(e.messages.find(m=>m.action==='begin').data.chapters.length,3);assert.deepEqual(e.puts.map(p=>p.part),['1','2','3']);assert.equal(e.state.status,'complete');assert.equal(e.failures.length,0);
    });
    await scenario('rejects an incomplete server index before changing a complete copy',{parts:['1'],expected:3,existing:true},e=>{
        assert.equal(e.messages.filter(m=>m.action==='begin').length,0);assert.equal(e.state.status,'complete');assert(e.failures[0].includes('неполное'));
    });
    await scenario('resumes only missing staged chapters',{parts:['1','2','3'],saved:['1'],existing:true},e=>{
        assert.deepEqual(e.puts.map(p=>p.part),['2','3']);assert(!e.requests.some(url=>url.endsWith('/1')));assert.equal(e.state.status,'complete');
    },true);
    await scenario('resuming a single-part work replaces saved root text with the already fetched current page',{single:true,saved:['root'],existing:true},e=>{
        assert.deepEqual(e.puts.map(p=>p.part),['root']);
        assert(e.puts[0].html.includes('Root text'));assert.equal(e.requests.length,1);
        assert.equal(e.state.status,'complete');assert.equal(e.failures.length,0);
    });
    await scenario('imports preserved progress when downloading a removed single-part work again',{single:true,progress:{updated:1000,values:{fic_last_active_123:'root',fic_pos_123_root:'0.65'}}},e=>{
        assert.equal(e.w.localStorage.getItem('fic_pos_123_root'),'0.65');assert.equal(e.state.progress.values.fic_pos_123_root,'0.65');assert.equal(e.messages.filter(m=>m.action==='progress').length,0);
    });
    await scenario('can stop its own committed BEGIN after its response is lost',{beginAckLost:true},e=>{
        assert.equal(e.state.status,'paused');assert.equal(e.puts.length,0);assert.equal(e.messages.find(m=>m.action==='pause').data.token,e.messages.find(m=>m.action==='begin').data.token);
    });
    await scenario('recognizes a committed finish after its response is lost',{finishAckLost:true},e=>{
        assert.equal(e.state.status,'complete');assert.equal(e.messages.filter(m=>m.action==='pause').length,0);assert.equal(e.messages.find(m=>m.action==='download-control'&&m.data.op==='release').data.completed,true);
    });
    await scenario('does not write chapters after cancellation during BEGIN',{abortOnBegin:true},e=>{
        assert.equal(e.state.status,'paused');assert.equal(e.puts.length,0);
    });
    await scenario('saved images keep local bytes and cannot be reset to a remote lazy source',{parts:['1'],chapterExtra:'<img src="https://pictures.test/a.png" data-src="https://pictures.test/a.png" srcset="https://pictures.test/b.png 2x">',image:{data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPF8AAAAASUVORK5CYII='}},e=>{
        const doc=new e.w.DOMParser().parseFromString(e.puts[0].html,'text/html'),img=doc.querySelector('img');
        assert(img.getAttribute('src').startsWith('data:image/png'));assert.equal(img.getAttribute('data-src'),null);assert.equal(img.getAttribute('srcset'),null);assert.equal(img.getAttribute('loading'),'lazy');
    });
    await scenario('keeps optional image failures local and stores each footnote once',{parts:['1'],chapterExtra:'<img src="https://pictures.test/a.png"><img src="https://pictures.test/a.png"><span class="footnote" id="fn_2">Reference</span>',notes:'<div class="part-footnotes"><div id="fn_1" class="footnote-item">One note</div></div><script>const textFootnotes={"fn_1":"One note","fn_2":"Mapped note"};</script>',image:{data:'',host:'pictures.test',hostBlockedMs:60000}},e=>{
        assert.equal(e.state.status,'complete');assert.equal(e.messages.filter(m=>m.action==='image').length,1);assert.equal(e.messages.filter(m=>m.action==='download-control'&&m.data.op==='block').length,0);
        const doc=new e.w.DOMParser().parseFromString(e.puts[0].html,'text/html');assert.equal(doc.querySelectorAll('#fn_1').length,1);assert.equal(doc.querySelectorAll('img').length,0);
        assert.equal(doc.querySelectorAll('.footnote-item#fn_2').length,1);assert.equal(doc.querySelector('.footnote-item#fn_2').textContent,'Mapped note');
    });
    await t.test('does not consume a pending task before the work document is ready',async()=>{
        const e=await downloadEnvironment({initiallyEmpty:true,pending:{work:'123',update:false}});try {
            e.ready();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(e.messages.filter(m=>m.action==='pending-download').length,0);
            e.w.document.body.innerHTML=e.rootHtml(['1','2'])+'<div id="m3-book-card-root"></div>';
            const deadline=Date.now()+2000;while(e.state.status!=='complete'&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));
            assert.equal(e.state.status,'complete');assert.equal(e.messages.find(m=>m.action==='pending-download').data.work,'123');
        } finally {e.w.close();}
    });
});

// A shared preference uses the native revision, never a stale per-origin cache.
test('general UI scale serializes rapid choices and rejects stale native state',async()=>{
    let receive,disconnect;const pending=[];
    const browser={runtime:{connectNative(){return {onMessage:{addListener(fn){receive=fn;}},onDisconnect:{addListener(fn){disconnect=fn;}},postMessage(message){if(message.type==='offline-request')pending.push(message);}};}}};
    const {w,core}=environment(browser);
    try {
        receive({type:'native-capabilities',offline:true,uiScale:{value:1.2,revision:3}});
        assert.equal(core.getUiScale(),1.2);
        core.setUiScale(1.3);core.setUiScale(1.4);core.setUiScale(1.5);
        assert.equal(pending.length,1);assert.equal(core.getUiScale(),1.5);
        const reply=(message,value,revision)=>receive({type:'offline-result',id:message.id,ok:true,result:{value,revision}});
        reply(pending[0],1.3,4);await Promise.resolve();await Promise.resolve();
        assert.equal(pending.length,2);assert.equal(pending[1].data.value,1.5);assert.equal(core.getUiScale(),1.5);
        reply(pending[1],1.5,5);await Promise.resolve();await Promise.resolve();
        receive({type:'ui-scale',state:{value:.8,revision:2}});assert.equal(core.getUiScale(),1.5);
        receive({type:'ui-scale',state:{value:2,revision:6}});assert.equal(core.getUiScale(),2);
        assert.equal(w.localStorage.getItem('fb_text_zoom'),'2.00');
        assert.equal(core.setUiScale(NaN),2);assert.equal(core.setUiScale(3),2);
        disconnect();core.setUiScale(.75);assert.equal(core.getUiScale(),.75);
    }finally{w.close();}
    const migrated=environment(browser,{fb_text_zoom:'1.65'});
    try {
        pending.length=0;
        receive({type:'native-capabilities',offline:true,uiScale:{value:null,revision:0}});
        assert.equal(pending.length,1);assert.equal(pending[0].data.migrate,true);assert.equal(pending[0].data.value,1.65);
        receive({type:'offline-result',id:pending[0].id,ok:true,result:{value:1.8,revision:2}});
        await Promise.resolve();assert.equal(migrated.core.getUiScale(),1.8);
    }finally{migrated.w.close();}
    const fresh=environment(browser);
    try {
        pending.length=0;
        receive({type:'native-capabilities',offline:true,uiScale:{value:null,revision:0}});
        assert.equal(pending.length,0);assert.equal(fresh.w.localStorage.getItem('fb_text_zoom'),null);
        receive({type:'native-capabilities',offline:true});fresh.core.setUiScale(1.25);
        assert.equal(pending.length,0);assert.equal(fresh.core.getUiScale(),1.25);
    }finally{fresh.w.close();}
});

test('continuation uses exact chapter completion and a verified work index without touching progress',()=>{
    const {w,core}=environment();
    try {
        const chapters=[1,2,3].map(id=>({partId:String(id),title:'Глава '+id}));
        core.rememberWork({ficId:'123',title:'Работа'});
        w.localStorage.setItem('fic_last_active_123','1');w.localStorage.setItem('fic_pos_123_1','.996');
        w.localStorage.setItem('fic_anchor_123_1','saved-anchor');core.recordReading({ficId:'123',partId:'1'});
        core.rememberReadingIndex({ficId:'123',chapters,status:'finished',complete:true});
        assert.equal(core.readReadingHistory()[0].state,'reading');
        w.localStorage.setItem('fic_pos_123_1','1');
        let item=core.readReadingHistory()[0];assert.equal(item.state,'next');assert.equal(item.pct,1);assert.equal(item.resumePct,0);assert.equal(item.resumeUrl,'https://ficbook.net/readfic/123/2');
        w.localStorage.setItem('fic_pos_123_2','.4');assert.equal(core.readReadingHistory()[0].resumePct,.4);
        core.hideReading('123');assert.equal(core.readReadingHistory()[0].hidden,true);
        assert.equal(w.localStorage.getItem('fic_pos_123_1'),'1');assert.equal(w.localStorage.getItem('fic_anchor_123_1'),'saved-anchor');
        core.restoreReading('123');assert.equal(core.readReadingHistory()[0].hidden,false);
        core.hideReading('123');core.recordReading({ficId:'123',partId:'1',restored:true,updatedAt:1});assert.equal(core.readReadingHistory()[0].hidden,true);
        core.recordReading({ficId:'123',partId:'1'});assert.equal(core.readReadingHistory()[0].hidden,false);
        w.localStorage.setItem('fic_pos_123_3','1');w.localStorage.setItem('fic_last_active_123','3');core.recordReading({ficId:'123',partId:'3',chapters});
        assert.equal(core.readReadingHistory()[0].state,'finished');
        core.rememberReadingIndex({ficId:'123',chapters,status:'В процессе',complete:true});assert.equal(core.readReadingHistory()[0].state,'waiting');assert.equal(core.readReadingHistory()[0].resumeUrl,'https://ficbook.net/readfic/123');
        core.rememberReadingIndex({ficId:'123',chapters:[...chapters,{partId:'4',title:'Новая глава'}],status:'ongoing',complete:true});
        item=core.readReadingHistory()[0];assert.equal(item.state,'next');assert.equal(item.nextTitle,'Новая глава');
        core.rememberWork({ficId:'123',title:'Новое название'});assert.equal(core.readReadingHistory()[0].state,'next');
        core.rememberReadingIndex({ficId:'123',chapters,status:'finished',complete:false});assert.equal(core.readReadingHistory()[0].state,'reading');
        assert.equal(core.hideReading('../bad'),false);
        w.localStorage.setItem('fic_last_active_421','root');w.localStorage.setItem('fic_pos_421_root','.4');
        for(let n=500;n<520;n++){const ficId=String(n);core.rememberWork({ficId,title:'Finished '+n});w.localStorage.setItem('fic_last_active_'+ficId,'root');w.localStorage.setItem('fic_pos_'+ficId+'_root','1');core.recordReading({ficId});core.rememberReadingIndex({ficId,chapters:[{partId:'root',title:'One part'}],status:'finished',complete:true});}
        assert(core.readReadingHistory({continuationsOnly:true}).some(item=>item.ficId==='421'),'Completed recent works must not consume the continuation limit');
        assert(!core.readReadingHistory({continuationsOnly:true}).some(item=>Number(item.ficId)>=500));
        for(let n=500;n<520;n++)core.rememberReadingIndex({ficId:String(n),chapters:[{partId:'root',title:'One part'}],status:'ongoing',complete:true});
        assert(core.readReadingHistory({continuationsOnly:true}).slice(0,2).some(item=>item.ficId==='421'),'Waiting works must follow active reading even beyond the old recent limit');
    }finally{w.close();}
});
test('work index distinguishes complete single-part works from incomplete lists and chapter pages',()=>{
    const {w,core}=environment();
    try {
        const doc=html=>new w.DOMParser().parseFromString(html,'text/html');
        const hat='<section class="fanfic-hat"><div class="mb-10">Размер: 8 страниц, 3 части</div></section>';
        const list='<ul class="list-of-fanfic-parts">'+[1,2,3].map(n=>'<li class="part"><a class="part-link" href="/readfic/123/'+n+'#part_content"><h3>Глава '+n+'</h3></a></li>').join('')+'</ul>';
        const badge='<section class="fanfic-badges"><div class="ds-label ds-label-status-finished">Завершён</div></section>';
        const full=core.readingIndex(doc(badge+hat+list),'123','https://ficbook.net/readfic/123');
        assert.equal(full.complete,true);assert.equal(full.status,'finished');assert.equal(full.chapters.length,3);
        const partial=core.readingIndex(doc(hat+list.replace('href="/readfic/123/2#part_content"','href="/readfic/other/2"')),'123','https://ficbook.net/readfic/123');
        assert.equal(partial.complete,false);assert.equal(partial.canAdvance,false);
        assert.equal(core.readingIndex(doc(list),'123','https://ficbook.net/readfic/123/1').complete,false);
        const single=core.readingIndex(doc(badge+hat.replace('3 части','1 часть')+'<div id="content" class="js-part-text">Text</div>'),'123','https://ficbook.net/readfic/123');
        assert.equal(single.complete,true);assert.equal(single.chapters[0].partId,'root');
        assert.equal(core.readingIndex(doc('<div id="content" class="js-part-text">Text</div>'),'123','https://ficbook.net/readfic/123').complete,false);
    }finally{w.close();}
});
