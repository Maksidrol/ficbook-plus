const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, firefox } = require('./dependencies.cjs')('playwright');
const { chapter, workCard, homeBody, homePromo, documentHtml, scrollToFraction, nextViaUI } = require('./browser-helpers.cjs');
const assets = path.resolve(__dirname,'../app/src/main/assets/ficbook_extension');
const copy = value => JSON.parse(JSON.stringify(value));
function storeSeed(single=false) {
  return { id:'123',title:'Скачанная работа',cover:'',status:single?'complete':'paused',error:'',modified:Date.now(),
    chapters:single?[{id:'root',title:'Одна глава'}]:[1,2,3].map(n=>({id:String(n),title:'Part '+n})),
    html:single?{root:chapter(1,{navigation:false})}:{1:chapter(1,{navigation:false}),2:chapter(2,{navigation:false})},
    progress:{updated:0,values:{}} };
}
async function returnToLibrary(page) {
  if (!await page.locator('[aria-label="Настройки чтения"].open').count()) await page.locator('#m3-fab').click();
  await page.getByRole('link',{name:'Карточка книги',exact:true}).click();
  await page.locator('#m3-book-card-root').waitFor();
  await page.getByRole('button',{name:'Выйти из читалки',exact:true}).click();
  await page.locator('.offline-work').waitFor();
}
async function setup(browser, { work=storeSeed(), extraWorks=[], initial='http://127.0.0.1/offline.html', responseFor, noWork=false, preferences={value:null,updated:0}, pendingDownload=null, beforeNative, nativeFailure=()=>null, waitUntil='domcontentloaded', network={online:true}, requestGate={blockedMs:0,waitMs:0,busy:false}, imageResult={data:''}, restoredSite=false, handshakeOnly=false }={}) {
  const works = new Map([...(noWork?[]:[[work.id,copy(work)]]),...extraWorks.map(w=>[w.id,copy(w)])]), messages=[], requests=[], errors=[];
  const updates=new Map();
  const context = await browser.newContext({viewport:{width:390,height:844}});
  let preparedSite=null,siteTicket=null;
  const describe = id => { const w=works.get(id);if(!w)throw Error('Работа не загружена');return {...copy(w),chapters:w.chapters.map(c=>({...c,saved:Object.hasOwn(w.html,c.id)})),saved:w.chapters.filter(c=>Object.hasOwn(w.html,c.id)).length,bytes:Object.values(w.html).join('').length}; };
  const describeDownload=id=>{const base=describe(id), stage=updates.get(id);if(!stage)return base;return {...base,...copy(stage.meta),staged:true,chapters:stage.meta.chapters.map(c=>({...c,saved:Object.hasOwn(stage.html,c.id)})),saved:stage.meta.chapters.filter(c=>Object.hasOwn(stage.html,c.id)).length};};
  await context.exposeBinding('__offlineNative', async (source,message) => {
    messages.push(copy(message)); if(message.type==='capabilities-request')return {type:'native-capabilities',offline:true}; if(message.type!=='offline-request')return null;
    const {action,data={}}=message;
    try {
      if(beforeNative)await beforeNative(message);
      const failure=nativeFailure(action,data);if(failure)throw Error(failure);
      let result={};
      if(action==='back-site') { if(!network.online)throw Error('Нет подключения к интернету'); result={opened:restoredSite}; }
      else if(action==='check-site') {
        if(!network.online)throw Error('Нет подключения к интернету. Скачанное доступно без сети');
        const candidate=preparedSite||await context.newPage();
        try {
          if(!preparedSite)await candidate.goto('https://ficbook.net/',{waitUntil:'domcontentloaded'});
          await candidate.evaluate(()=>window.__sendNative({type:'home-state-request',id:12345}));
          const state=await candidate.evaluate(()=>FicbookCore.homeState());
          if(state==='error')throw Error('Сайт временно недоступен. Попробуйте позже');
          if(state!=='ready'&&state!=='challenge')throw Error('Сайт не отвечает. Попробуйте позже');
          preparedSite=candidate;siteTicket='site-ticket';result={ready:true,ticket:siteTicket};
        }catch(error){await candidate.close();preparedSite=null;throw error;}
      }
      else if(action==='online'&&data.path==='/') {
        if(!network.online)throw Error('Нет подключения к интернету. Скачанное доступно без сети');
        if(!siteTicket||data.ticket!==siteTicket)throw Error('Страница сайта изменилась. Повторите переход');
        result={opened:true};
      }
      else if(action==='online'&&data.path?.startsWith('/readfic/')&&!data.download) {
        if (!network.online) throw Error('Нет подключения к интернету');
        await source.page.goto('https://ficbook.net'+data.path,{waitUntil:'domcontentloaded'});result={opened:true};
      }
      else if(action==='download-control'){
        if(data.op==='block')requestGate.blockedMs=Math.max(requestGate.blockedMs,15*60000,Number(data.retryAfter)*1000||0);
        result={blockedMs:requestGate.blockedMs,waitMs:requestGate.waitMs,busy:requestGate.busy,lease:data.op==='acquire'&&!requestGate.blockedMs&&!requestGate.busy?'test-lease':null};
      }
      else if(action==='image')result=imageResult;
      else if(action==='download-page'){
        if(!network.online)throw Error('Нет подключения к интернету');
        const url=new URL(data.url),part=url.pathname.split('/')[3];
        assert.equal(url.hostname,'ficbook.net'); assert.equal(url.pathname.split('/')[2],data.work);
        requests.push({url:url.href,type:'native'});
        result={html:documentHtml(part?chapter(Number(part)):workCard())};
      }
      else if(action==='list')result={total:works.size,offset:data.offset||0,works:[...works.values()].sort((a,b)=>(b.progress.updated||b.modified)-(a.progress.updated||a.modified)||b.modified-a.modified||a.id.localeCompare(b.id)).slice(data.offset||0,(data.offset||0)+40).map(item=>{const w=describe(item.id);delete w.card;const last=w.progress.values['fic_last_active_'+item.id];return {...w,chapterCount:w.chapters.length,resumePart:w.chapters.find(c=>c.id===last&&c.saved)?.id||w.chapters.find(c=>c.saved)?.id||'',hasResume:w.chapters.some(c=>c.id===last&&c.saved)};})};
      else if(action==='network-state'||action==='retry-site'){result={online:network.online,validated:network.validated===true,preparing:action==='retry-site'&&network.online};}
      else if(action==='pending-download'){if(pendingDownload?.work===data.work){result=pendingDownload;pendingDownload=null;}}
      else if(action==='settings'){if(data.value&&data.updated>preferences.updated)Object.assign(preferences,{value:data.value,updated:data.updated});result={...preferences};}
      else if(action==='work')result=describe(data.work);
      else if(action==='download-state')result={...describeDownload(data.work),owned:works.get(data.work).token===data.token};
      else if(action==='card'){const work=works.get(data.work);if(work.status!=='downloading'&&!updates.has(data.work))Object.assign(work,{card:copy(data.card),title:data.title,author:data.author,description:data.description});result=describe(data.work);}
      else if(action==='chapter'){const w=describe(data.work);if(!Object.hasOwn(w.html,data.part))throw Error('Эта глава ещё не скачана');result={...w,part:data.part,html:w.html[data.part]};}
      else if(action==='begin'){
        const old=works.get(data.work),meta={id:data.work,title:data.title,author:data.author,description:data.description,cover:data.cover||old?.cover||'',chapters:data.chapters,card:data.card||old?.card,update:!!old&&(data.update||updates.has(data.work)||old.status==='complete')};
        if(meta.update){const stage=updates.get(data.work)||{meta,html:{}};for(const c of stage.meta.chapters){const next=meta.chapters.find(n=>n.id===c.id);if(!next||next.title!==c.title||(next.revision||'')!==(c.revision||''))delete stage.html[c.id];}stage.meta=meta;updates.set(data.work,stage);Object.assign(old,{status:'downloading',error:'',token:data.token,update:true,hasCompleteCopy:old.status==='complete'||old.hasCompleteCopy});}
        else works.set(data.work,{...meta,status:'downloading',error:'',modified:Date.now(),html:old?.html||{},progress:old?.progress||{updated:0,values:{}},token:data.token});
        result={...describeDownload(data.work),token:data.token};
      }
      else if(action==='put'){const target=updates.get(data.work)||works.get(data.work);target.html[data.part]=data.html;result=describeDownload(data.work);}
      else if(action==='finish'){const w=describeDownload(data.work);assert.equal(w.saved,w.chapters.length);const stage=updates.get(data.work);if(stage){Object.assign(works.get(data.work),stage.meta,{html:stage.html,update:false});updates.delete(data.work);}works.get(data.work).status='complete';result=describe(data.work);}
      else if(action==='pause'||action==='cancel'){const w=works.get(data.work);w.status='paused';w.error=data.error||'';}
      else if(action==='delete'){works.delete(data.work);updates.delete(data.work);}
      else if(action==='progress'){const w=works.get(data.work);if(w&&data.updated>w.progress.updated){Object.assign(w.progress.values,data.values);w.progress.updated=data.updated;}result=w?.progress||{};}
      else if(action==='reset-progress'){const w=works.get(data.work);for(const part of data.parts){w.progress.values['fic_pos_'+data.work+'_'+part]=null;w.progress.values['fic_anchor_'+data.work+'_'+part]=null;}if(data.parts.includes(w.progress.values['fic_last_active_'+data.work]))w.progress.values['fic_last_active_'+data.work]=null;w.progress.updated=data.updated;result=w.progress;}
      return {type:'offline-result',id:message.id,ok:true,result};
    }catch(error){return {type:'offline-result',id:message.id,ok:false,error:error.message};}
  });
  await context.addInitScript(({handshakeOnly}) => {
    window.browser={runtime:{connectNative(){
      const listeners=[];const port={onMessage:{addListener(fn){listeners.push(fn);}},onDisconnect:{addListener(){}},postMessage(message){window.__offlineNative(message).then(response=>{if(response)listeners.forEach(fn=>fn(response));});}};
      window.__sendNative=message=>listeners.forEach(fn=>fn(message));
      if(!handshakeOnly)setTimeout(()=>listeners.forEach(fn=>fn({type:'native-capabilities',offline:true})),0);return port;
    }}};
  },{handshakeOnly});
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());requests.push({url:url.href,type:route.request().resourceType()});
    if(responseFor&&await responseFor(route,url))return;
    if(url.hostname==='127.0.0.1'){
      const name=url.pathname.slice(1);const file=path.join(assets,name);
      if(!file.startsWith(assets+path.sep)||!fs.existsSync(file))return route.abort();
      return route.fulfill({contentType:name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(file)});
    }
    if(url.hostname==='ficbook.net'){
      const part=url.pathname.split('/')[3];const body=url.pathname==='/'?homeBody()+homePromo():part?chapter(Number(part)):workCard();
      return route.fulfill({contentType:'text/html',body:documentHtml(body,{bootstrap:route.request().resourceType()==='document'})});
    }
    return route.abort();
  });
  const page=await context.newPage();page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(initial,{waitUntil});
  return {context,page,messages,requests,errors,works,preferences,network};
}
for(const [name,engine] of [['Firefox',firefox],['Chromium',chromium]]) {
  test(name+': offline library, downloads and shared reader',async t=>{
    require('./browser-helpers.cjs').selectBrowserCases(t);
    const browser=await engine.launch({headless:true});
    try{
      await t.test('icon buttons preserve backgrounds, primary actions and offline navigation',async()=>{
        const {verifyIconFeedback}=require('./browser-helpers.cjs');const r=await setup(browser);
        try {
          await r.page.locator('.offline-work').waitFor();
          const continueButton=r.page.locator('.offline-continue'), before=await continueButton.evaluate(n=>getComputedStyle(n).backgroundColor);
          await verifyIconFeedback(r.page,r.page.getByRole('button',{name:'Удалить',exact:true}));
          await verifyIconFeedback(r.page,r.page.locator('[data-library-back]'));
          assert.equal(await continueButton.evaluate(n=>getComputedStyle(n).backgroundColor),before);
          await continueButton.click();await r.page.locator('#m3-fab').waitFor();
          await verifyIconFeedback(r.page,r.page.locator('#m3-fab'));
          await returnToLibrary(r.page);assert.equal(r.works.size,1);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('library shows partial chapters and confirms deletion without site requests',async()=>{
        const r=await setup(browser,{work:{...storeSeed(),status:'downloading'},handshakeOnly:true,network:{online:false}});try{
          await r.page.locator('.offline-work').waitFor();
          assert.equal(await r.page.locator('.offline-nav,#m3-bottom-nav').count(),0);
          assert.match(await r.page.locator('.offline-work').textContent(),/2 из 3 глав/);
          for(const width of [320,390]) {
            await r.page.setViewportSize({width,height:844});
            const buttons=r.page.locator('.offline-tools button');assert.equal(await buttons.count(),3);
            for(const button of await buttons.all()) {
              assert.equal(await button.textContent(),'');assert.equal(await button.locator('svg[aria-hidden="true"] path').count(),1);
              assert.equal(await button.getAttribute('title'),await button.getAttribute('aria-label'));
              const box=await button.boundingBox();assert.equal(box.width,44);assert.equal(box.height,44);
            }
            assert(await r.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
            const readBox=await r.page.locator('.offline-continue').boundingBox(), toolsBox=await r.page.locator('.offline-tools').boundingBox(), actionBox=await r.page.locator('.offline-actions').boundingBox();
            assert.equal(readBox.x,actionBox.x);assert(Math.abs(toolsBox.x+toolsBox.width-actionBox.x-actionBox.width)<1);
            assert.equal(await r.page.locator('.offline-continue').textContent(),'Продолжить');
          }
          assert.equal(await r.page.locator('.offline-work summary').filter({hasText:'Главы'}).count(),0);
          await r.page.getByRole('button',{name:'Приостановить',exact:true}).click();await r.page.getByRole('button',{name:'Приостановить',exact:true}).waitFor({state:'detached'});
          assert.equal(r.works.get('123').status,'paused');
          r.page.once('dialog',dialog=>dialog.dismiss());await r.page.getByRole('button',{name:'Удалить',exact:true}).click();assert.equal(r.works.size,1);
          r.page.once('dialog',dialog=>dialog.accept());await r.page.getByRole('button',{name:'Удалить',exact:true}).click();
          await r.page.locator('.offline-work').waitFor({state:'detached'});assert.equal(r.works.size,0);
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,0);
          assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('library has an opaque dark canvas before its stylesheet loads',async()=>{
        let release;const gate=new Promise(resolve=>{release=resolve;});
        const r=await setup(browser,{waitUntil:'commit',responseFor:async(route,url)=>{if(url.pathname==='/offline.css')await gate;return false;}});try{
          // Firefox suppresses painting until render-blocking CSS arrives; inspect
          // the parsed document while that stylesheet is deliberately held back.
          await r.page.locator('h1').waitFor({state:'attached'});
          const colors=await r.page.evaluate(()=>({html:getComputedStyle(document.documentElement).backgroundColor,body:getComputedStyle(document.body).backgroundColor,opacity:getComputedStyle(document.documentElement).opacity}));
          assert.deepEqual(colors,{html:'rgb(20, 20, 20)',body:'rgb(20, 20, 20)',opacity:'1'});
          release();await r.page.locator('.offline-work').waitFor();assert.deepEqual(r.errors,[]);
        }finally{release();await r.context.close();}
      });
      await t.test('local presentation never exposes source markup while reader scripts are delayed',async()=>{
        let release;const gate=new Promise(resolve=>{release=resolve;});let waiting=false;
        const r=await setup(browser,{responseFor:async(route,url)=>{
          if(url.pathname==='/ficbook_progress.js'){waiting=true;await gate;}return false;
        }});
        try {
          await r.page.getByRole('button',{name:'Продолжить чтение',exact:true}).click();
          const until=Date.now()+7000;while(!waiting){assert(Date.now()<until);await new Promise(resolve=>setTimeout(resolve,20));}
          await r.page.waitForFunction(()=>!!globalThis.FicbookOffline);
          assert.equal(await r.page.locator('#content,#clean-reader-container,#m3-book-card-root').count(),0);
          assert.equal(await r.page.evaluate(()=>FicbookOffline.sourceReady()),false);
          assert.equal(await r.page.evaluate(()=>document.documentElement.hasAttribute('data-offline-pending')),true);
          assert.equal(r.messages.filter(m=>m.action==='presentation-ready'&&m.data?.url.includes('ficId=123')).length,0);
          release();
          await r.page.waitForFunction(()=>document.querySelector('#clean-reader-container #content')&&
            !document.getElementById('m3-anti-fouc-shield')&&!document.documentElement.hasAttribute('data-offline-pending'));
          assert.equal(await r.page.locator('#content').evaluate(n=>getComputedStyle(n).visibility),'visible');
          await r.page.getByRole('button',{name:'Меню настроек',exact:true}).click();
          await r.page.getByRole('link',{name:'Карточка книги',exact:true}).click();
          await r.page.waitForFunction(()=>document.getElementById('m3-book-card-root')&&
            !document.getElementById('m3-anti-fouc-shield')&&!document.documentElement.hasAttribute('data-offline-pending'));
          assert.equal(await r.page.locator('#m3-book-card-root').evaluate(n=>getComputedStyle(n).visibility),'visible');
          await r.page.getByRole('button',{name:'Выйти из читалки',exact:true}).click();
          await r.page.locator('.offline-work').waitFor();
          assert.equal(await r.page.evaluate(()=>document.documentElement.hasAttribute('data-offline-pending')),false);
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,0);
          assert.deepEqual(r.errors,[]);
        }finally{release();await r.context.close();}
      });
      await t.test('menu transitions report the mounted navigation and reader has no bottom menu',async()=>{
        const r=await setup(browser,{initial:'https://ficbook.net/'});try{
          await r.page.locator('#m3-bottom-nav [data-tab="collections"]').click();
          await r.page.waitForURL('**/home/collections');await r.page.locator('#m3-bottom-nav').waitFor();
          assert.equal(await r.page.evaluate(()=>getComputedStyle(document.documentElement).opacity),'1');
          await r.page.evaluate(()=>window.__sendNative({type:'page-state-request'}));await r.page.waitForTimeout(100);
          assert(r.messages.some(m=>m.type==='page-state'&&new URL(m.url).pathname==='/home/collections'&&m.nav===true&&m.reader===false));
          await r.page.goto('https://ficbook.net/readfic/123/1',{waitUntil:'domcontentloaded'});await r.page.locator('#m3-fab').waitFor();
          assert.equal(await r.page.locator('#m3-bottom-nav,.offline-nav,.m3-offline-download').count(),0);
          await r.page.evaluate(()=>window.__sendNative({type:'page-state-request'}));await r.page.waitForTimeout(100);
          assert(r.messages.some(m=>m.type==='page-state'&&new URL(m.url).pathname==='/readfic/123/1'&&m.reader===true&&m.nav===false));
          await r.page.getByRole('button',{name:'Меню настроек'}).click();assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('same reader opens saved chapters, preserves missing-chapter content and makes no network fetch',async()=>{
        const r=await setup(browser);try{
          await r.page.getByRole('button',{name:'Продолжить чтение',exact:true}).click();await r.page.locator('#m3-fab').waitFor();
          assert.equal(await r.page.locator('#content').getAttribute('data-audit-part'),'1');
          assert.equal(await r.page.locator('.offline-reader-library').count(),0);
          await r.page.locator('#m3-fab').click();
          await r.page.getByRole('button',{name:'Открыть оглавление',exact:true}).click();
          await r.page.waitForFunction(()=>document.querySelectorAll('.m3-ch-item').length===3);
          assert.deepEqual(await r.page.locator('.m3-ch-item .m3-ch-item-title').allTextContents(),['1. Part 1','2. Part 2','3. Part 3']);
          assert.equal(await r.page.locator('.m3-ch-item.is-selected .m3-ch-item-title').textContent(),'1. Part 1');
          await r.page.getByRole('button',{name:'Обновить список глав',exact:true}).click();
          await r.page.waitForFunction(()=>document.querySelectorAll('.m3-ch-item').length===3);
          const beforeMissing=r.page.url();
          await r.page.locator('.m3-ch-item[aria-disabled="true"]').click({force:true});
          assert.equal(r.page.url(),beforeMissing);assert.equal(await r.page.locator('#content').getAttribute('data-audit-part'),'1');
          await r.page.locator('.m3-ch-item').nth(1).click();
          await r.page.waitForFunction(()=>document.querySelector('#content')?.getAttribute('data-audit-part')==='2');
          const before=r.page.url();await nextViaUI(r.page);
          await r.page.getByRole('status').filter({hasText:'Эта глава ещё не скачана'}).waitFor();
          assert.equal(await r.page.locator('#content').getAttribute('data-audit-part'),'2');assert.equal(r.page.url(),before);
          await returnToLibrary(r.page);
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,0);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('single-part work restores progress with ordinary reader controls',async()=>{
        const work=storeSeed(true);work.progress={updated:Date.now(),values:{fic_last_active_123:'root',fic_pos_123_root:'0.55'}};
        const r=await setup(browser,{work,initial:'http://127.0.0.1/offline.html?native=test-session'});try{
          await r.page.getByRole('link',{name:work.title,exact:true}).click();await r.page.locator('#m3-book-card-root').waitFor();
          assert.equal(await r.page.getByRole('button',{name:'Поделиться ссылкой',exact:true}).count(),0);
          const online=await setup(browser,{initial:'https://ficbook.net/readfic/123'});try {
            await online.page.locator('#m3-book-card-root').waitFor();
            assert.equal(await online.page.getByRole('button',{name:'Поделиться ссылкой',exact:true}).count(),1);
            const metrics=page=>page.evaluate(()=>Object.fromEntries(['.m3-card-top-bar-btn','.m3-card-dock-icon-btn','.m3-card-dock-read-pill'].map(selector=>{
              const node=document.querySelector(selector), css=getComputedStyle(node), box=node.getBoundingClientRect(), svg=node.querySelector('svg')?.getBoundingClientRect();
              return [selector,{height:box.height,width:selector.includes('read-pill')?null:box.width,padding:css.padding,fontSize:css.fontSize,lineHeight:css.lineHeight,borderRadius:css.borderRadius,boxSizing:css.boxSizing,svg:svg?{width:svg.width,height:svg.height}:null}];
            })));
            for(const width of [320,390]) for(const scale of [1,1.5]) {
              for(const page of [r.page,online.page]) { await page.setViewportSize({width,height:844}); await page.evaluate(value=>document.documentElement.style.setProperty('--m3-font-scale',String(value)),scale); }
              assert.deepEqual(await metrics(r.page),await metrics(online.page));
            }
            await r.page.evaluate(()=>document.documentElement.style.setProperty('--m3-font-scale','1'));
          } finally { await online.context.close(); }
          assert.equal(await r.page.locator('.m3-offline-download').count(),0);
          assert.equal(await r.page.getByRole('button',{name:'Отклики',exact:true}).isDisabled(),true);assert.equal(await r.page.getByRole('button',{name:'Сборники',exact:true}).isDisabled(),true);
          await r.page.getByRole('link',{name:'Продолжить чтение',exact:true}).click();await r.page.locator('#m3-fab').waitFor();
          assert.equal(new URL(r.page.url()).searchParams.get('native'),'test-session');
          const pct=await r.page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));assert(Math.abs(pct-.55)<.035,pct);
          await r.page.locator('#m3-fab').click();
          await r.page.getByRole('button',{name:'Открыть оглавление',exact:true}).click();
          await r.page.waitForFunction(()=>document.querySelectorAll('.m3-ch-item').length===1);
          assert.equal(await r.page.locator('.m3-ch-item.is-selected .m3-ch-item-title').textContent(),'1. Одна глава');
          await r.page.evaluate(()=>FicbookCore.handleBack());
          await r.page.locator('#m3-fab').click();await r.page.locator('.m3-connected-btn').first().waitFor();
          await r.page.evaluate(()=>window.__sendNative({type:'back',id:200}));await r.page.waitForTimeout(100);
          assert(r.messages.some(m=>m.type==='back-result'&&m.id===200&&m.handled===true));assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('large library pagination keeps every work and ignores obsolete responses',async()=>{
        const extraWorks=Array.from({length:65},(_,i)=>({...storeSeed(true),id:String(1000+i),title:'Работа '+i,modified:10000-i}));
        let release,arrive;const gate=new Promise(resolve=>{release=resolve;});const arrived=new Promise(resolve=>{arrive=resolve;});let held=false;
        const r=await setup(browser,{noWork:true,extraWorks,beforeNative:async message=>{
          if(message.action==='list'&&message.data.offset===40&&!held){held=true;arrive();await gate;}
        }});try{
          await r.page.locator('.offline-work').first().waitFor();assert.equal(await r.page.locator('.offline-work').count(),40);
          await r.page.getByRole('button',{name:'Следующие работы',exact:true}).click();await arrived;
          await r.page.getByRole('button',{name:'Следующие работы',exact:true}).click();
          await r.page.getByRole('button',{name:'Предыдущие работы',exact:true}).waitFor();assert.equal(await r.page.locator('.offline-work').count(),25);
          assert.equal(await r.page.locator('.offline-work h2').first().textContent(),'Работа 40');
          await r.page.getByRole('button',{name:'Предыдущие работы',exact:true}).click();await r.page.getByRole('button',{name:'Следующие работы',exact:true}).waitFor();
          release();await r.page.waitForTimeout(150);assert.equal(await r.page.locator('.offline-work').count(),40);
          assert.equal(await r.page.locator('.offline-work h2').first().textContent(),'Работа 0');
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,0);assert.deepEqual(r.errors,[]);
        }finally{release();await r.context.close();}
      });
      await t.test('offline chapter progress returns to the website and survives another offline opening',async()=>{
        const first=await setup(browser,{initial:'http://127.0.0.1/offline.html?ficId=123&partId=1'});let saved;
        try{
          await first.page.locator('#m3-fab').waitFor();await scrollToFraction(first.page,.6);await first.page.waitForTimeout(300);
          await nextViaUI(first.page);await scrollToFraction(first.page,.35);await first.page.waitForTimeout(300);
          await returnToLibrary(first.page);saved=copy(first.works.get('123'));
          assert.equal(saved.progress.values.fic_last_active_123,'2');assert(Math.abs(Number(saved.progress.values.fic_pos_123_2)-.35)<.03);assert.deepEqual(first.errors,[]);
        }finally{await first.context.close();}
        const online=await setup(browser,{work:saved,initial:'https://ficbook.net/'});
        try{
          await online.page.locator('.m3-resume-card').waitFor();assert((await online.page.locator('.m3-resume-card').getAttribute('href')).includes('/123/2'));
          assert(Math.abs(Number(await online.page.evaluate(()=>localStorage.getItem('fic_pos_123_2')))-.35)<.03);assert.deepEqual(online.errors,[]);
        }finally{await online.context.close();}
        const upgrade=await setup(browser,{work:saved,network:{online:true,validated:true}});try {
          await upgrade.page.getByRole('link',{name:saved.title,exact:true}).click();
          await upgrade.page.waitForURL('https://ficbook.net/readfic/123');await upgrade.page.locator('#m3-book-card-root').waitFor();
          await upgrade.page.waitForFunction(async()=> (await FicbookCore.requestNative('work',{work:'123'})).card?.version===1);
          assert.equal(upgrade.works.get('123').card.author.name,'Author');
          assert.equal(upgrade.works.get('123').progress.values.fic_pos_123_2,saved.progress.values.fic_pos_123_2);
          assert.equal(upgrade.messages.filter(m=>['begin','put','finish'].includes(m.action)).length,0);assert.deepEqual(upgrade.errors,[]);
        }finally { await upgrade.context.close(); }
        const reopened=await setup(browser,{work:saved,network:{online:false}});try{
          await reopened.page.getByRole('link',{name:saved.title,exact:true}).click();
          await reopened.page.locator('#m3-book-card-root').waitFor();
          assert.equal(await reopened.page.locator('.m3-card-work-title').textContent(),saved.title);
          assert.equal(await reopened.page.locator('#clean-reader-container').count(),0);
          await reopened.page.getByRole('button',{name:'Список глав',exact:true}).click();
          assert.equal(await reopened.page.locator('.m3-card-dock-chapter[aria-disabled="true"]').count(),1);
          assert.equal(await reopened.page.locator('.m3-card-dock-chapter[aria-disabled="true"] .m3-card-dock-chapter-title').textContent(),'3. Part 3');
          await reopened.page.getByRole('button',{name:'Список глав',exact:true}).click();
          await reopened.page.getByRole('button',{name:'Выйти из читалки',exact:true}).click();await reopened.page.locator('.offline-work').waitFor();
          await reopened.page.getByRole('button',{name:'Продолжить чтение',exact:true}).click();await reopened.page.locator('#m3-fab').waitFor();await reopened.page.waitForTimeout(700);
          assert.equal(await reopened.page.locator('#content').getAttribute('data-audit-part'),'2');
          const pct=await reopened.page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));assert(Math.abs(pct-.35)<.035,pct);
          assert.equal(reopened.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,0);assert.deepEqual(reopened.errors,[]);
        }finally{await reopened.context.close();}
      });
      await t.test('untrusted saved markup cannot execute scripts or fetch remote images',async()=>{
        const work=storeSeed(true);work.html.root+='<script>window.badOffline=true</script><img src="https://evil.invalid/pixel" onerror="window.badOffline=true"><iframe src="https://evil.invalid/frame"></iframe>';
        const r=await setup(browser,{work,initial:'http://127.0.0.1/offline.html?ficId=123'});try{
          await r.page.locator('#m3-fab').waitFor();assert.equal(await r.page.evaluate(()=>!!window.badOffline),false);
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='evil.invalid').length,0);
          assert.equal(await r.page.locator('#content iframe,#content script').count(),0);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('library downloads in place with preparation, chapter progress, pause and missing-chapter continuation',async()=>{
        const work=storeSeed();work.html={};
        let releaseFirst,arriveFirst,releaseSecond,arriveSecond,secondRequests=0;
        const first=new Promise(resolve=>{releaseFirst=resolve;}),firstArrived=new Promise(resolve=>{arriveFirst=resolve;});
        const second=new Promise(resolve=>{releaseSecond=resolve;}),secondArrived=new Promise(resolve=>{arriveSecond=resolve;});
        const r=await setup(browser,{work,beforeNative:async message=>{
          if(message.action==='download-page'&&message.data.url.endsWith('/1')){arriveFirst();await first;}
          if(message.action==='download-page'&&message.data.url.endsWith('/2')&&++secondRequests===1){arriveSecond();await second;}
        }});try{
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).click();await firstArrived;
          assert.equal(await r.page.locator('.offline-download-status').textContent(),'Скачивание');
          assert.equal(await r.page.locator('#m3-anti-fouc-shield,#m3-book-card-root,#ficbook-m3-reader-styles').count(),0);
          assert.equal(r.page.url(),'http://127.0.0.1/offline.html');
          releaseFirst();await secondArrived;
          assert.equal(await r.page.locator('.offline-download-status').textContent(),'Глава 1/3');
          assert.equal(await r.page.getByRole('button',{name:'Удалить',exact:true}).isDisabled(),true);
          await r.page.getByRole('button',{name:'Приостановить',exact:true}).click();releaseSecond();
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();
          assert.equal(await r.page.locator('.offline-download-status').textContent(),'Загрузка приостановлена');
          assert.deepEqual(Object.keys(r.works.get('123').html),['1']);
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).click();
          await r.page.getByRole('button',{name:'Обновить',exact:true}).waitFor();
          assert.equal(await r.page.locator('.offline-download-status').textContent(),'Скачано');
          assert.deepEqual(Object.keys(r.works.get('123').html),['1','2','3']);
          assert.equal(r.messages.filter(m=>m.action==='put'&&m.data.part==='1').length,1);
          assert.equal(r.messages.filter(m=>m.action==='online').length,0);
          assert.equal(r.requests.filter(req=>new URL(req.url).hostname==='ficbook.net'&&req.type==='document').length,0);
          assert.equal(r.messages.filter(m=>m.action==='download-control'&&m.data.op==='release').length,2);
          await r.page.getByRole('button',{name:'Продолжить чтение',exact:true}).click();await r.page.locator('#m3-fab').waitFor();
          assert.equal(await r.page.locator('#content').getAttribute('data-audit-part'),'1');
          await nextViaUI(r.page);await nextViaUI(r.page);
          assert.equal(await r.page.locator('#content').getAttribute('data-audit-part'),'3');assert.deepEqual(r.errors,[]);
        }finally{releaseFirst();releaseSecond();await r.context.close();}
      });
      await t.test('library update preserves published chapters on failure and resumes the staged copy in place',async()=>{
        const work=storeSeed();work.status='complete';work.html[3]=chapter(3,{navigation:false});let fail=true;
        const r=await setup(browser,{work,nativeFailure:(action,data)=>{if(action==='put'&&data.part==='2'&&fail){fail=false;return 'Недостаточно места для загрузки';}return null;}});try{
          await r.page.getByRole('button',{name:'Обновить',exact:true}).click();
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();
          assert.equal(await r.page.locator('.offline-download-status').textContent(),'Нет места');
          assert.equal(r.works.get('123').html[1],work.html[1]);
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).click();
          await r.page.getByRole('button',{name:'Обновить',exact:true}).waitFor();
          assert.equal(r.works.get('123').status,'complete');
          assert.equal(r.messages.filter(m=>m.action==='put'&&m.data.part==='1').length,1);
          assert(r.messages.filter(m=>m.action==='begin').every(m=>m.data.update));
          assert.equal(r.messages.filter(m=>m.action==='online').length,0);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('library download without network keeps local pages available and reports one inline failure',async()=>{
        const r=await setup(browser,{network:{online:false}});try{
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).click();
          await r.page.waitForFunction(()=>document.querySelector('.offline-download-status')?.textContent==='Нет сети');
          assert.equal(await r.page.locator('.offline-download-status').count(),1);
          assert.equal(r.messages.filter(m=>m.action==='online'||m.action==='begin').length,0);
          assert.equal(r.page.url(),'http://127.0.0.1/offline.html');
          await r.page.getByRole('button',{name:'Продолжить чтение',exact:true}).click();await r.page.locator('#m3-fab').waitFor();assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('online card downloads all real chapters and exposes native library navigation',async()=>{
        let release,arrive,releaseFirst,arriveFirst;const gate=new Promise(resolve=>{release=resolve;});const arrived=new Promise(resolve=>{arrive=resolve;});
        const firstGate=new Promise(resolve=>{releaseFirst=resolve;});const firstArrived=new Promise(resolve=>{arriveFirst=resolve;});
        const r=await setup(browser,{noWork:true,initial:'https://ficbook.net/readfic/123',responseFor:async(route,url)=>{
          if(url.hostname==='ficbook.net'&&url.pathname==='/readfic/123/1'){arriveFirst();await firstGate;}
          if(url.hostname==='ficbook.net'&&url.pathname==='/readfic/123/3'){arrive();await gate;}
          if(url.hostname==='ficbook.net'&&url.pathname==='/readfic/123'){await route.fulfill({contentType:'text/html',body:documentHtml(workCard('<a href="/fanfiction/test">Тестовый фэндом</a><div class="tags"><a class="tag" href="/tags/test">Ключевая метка</a></div><div itemprop="description"><b>Сохранённое описание</b></div>'))});return true;}return false;
        }});try{
          await r.page.getByRole('button',{name:'Скачать',exact:true}).waitFor();
          await r.page.waitForFunction(()=>document.querySelector('.m3-offline-download')?.disabled===false);
          assert.equal(await r.page.locator('.m3-offline-download').count(),1);
          const downloadBox=await r.page.locator('.m3-offline-download').boundingBox();assert.equal(downloadBox.width,44);assert.equal(downloadBox.height,44);
          const captionBox=await r.page.locator('.m3-offline-label').boundingBox();assert.equal(captionBox.width,1);assert.equal(captionBox.height,1);
          assert.equal(await r.page.locator('.m3-offline-progress').isVisible(),false);
          const initialIcon=await r.page.locator('.m3-offline-download path').getAttribute('d');
          await r.page.evaluate(()=>{for(let i=0;i<3;i++)dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
          assert.equal(await r.page.locator('.m3-offline-download').count(),1);
          assert.equal(await r.page.locator('.m3-offline-download').evaluate(node=>node.nextElementSibling?.getAttribute('aria-label')),'Поделиться ссылкой');
          const toolbar=await r.page.locator('.m3-card-top-bar').boundingBox();assert(toolbar.x>=0&&toolbar.x+toolbar.width<=390.5);
          assert.equal(await r.page.locator('.m3-offline-download svg[aria-hidden="true"]').count(),1);
          await r.page.getByRole('button',{name:'Скачать',exact:true}).click();await firstArrived;
          assert.equal(await r.page.locator('.m3-offline-progress').textContent(),'Скачивание');
          assert.equal(await r.page.locator('.m3-offline-download').getAttribute('aria-label'),'Скачивание. Приостановить загрузку');
          releaseFirst();await arrived;
          await r.page.getByRole('button',{name:'Загрузка · 2 из 3. Приостановить загрузку',exact:true}).waitFor();
          assert.notEqual(await r.page.locator('.m3-offline-download path').getAttribute('d'),initialIcon);
          assert.equal(await r.page.locator('.m3-offline-label').textContent(),'Загрузка · 2 из 3');
          assert.equal(await r.page.locator('.m3-offline-progress').textContent(),'Глава 2/3');
          assert.equal(await r.page.locator('.m3-offline-progress').isVisible(),true);
          for(const width of [320,390]) {
            await r.page.setViewportSize({width,height:844});
            await r.page.evaluate(()=>document.documentElement.style.setProperty('--m3-font-scale','1.5'));
            const progressBox=await r.page.locator('.m3-offline-progress').boundingBox();
            const pauseBox=await r.page.locator('.m3-offline-download').boundingBox();
            const shareBox=await r.page.getByRole('button',{name:'Поделиться ссылкой',exact:true}).boundingBox();
            const backBox=await r.page.getByRole('button',{name:'Выйти из читалки',exact:true}).boundingBox();
            assert(progressBox.x>=backBox.x+backBox.width);assert(progressBox.x+progressBox.width<=pauseBox.x);
            assert.equal(pauseBox.width,44);assert(shareBox.x+shareBox.width<=width);
          }
          await r.page.evaluate(()=>{document.querySelector('.m3-offline-progress').remove();dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
          await r.page.waitForFunction(()=>document.querySelector('.m3-offline-progress')?.textContent==='Глава 2/3');
          assert.equal(await r.page.locator('.m3-offline-progress').count(),1);release();
          await r.page.getByRole('button',{name:'Скачано'}).waitFor();
          assert.equal(await r.page.locator('.m3-offline-progress').isVisible(),false);
          assert.notEqual(await r.page.locator('.m3-offline-download path').getAttribute('d'),initialIcon);
          assert.equal(r.messages.filter(m=>m.action==='begin').length,1);
          assert.equal(r.works.get('123').status,'complete');assert.deepEqual(Object.keys(r.works.get('123').html),['1','2','3']);
          assert.equal(r.works.get('123').card.title,'Audit work');assert.equal(r.works.get('123').card.author.name,'Author');
          assert.equal(r.works.get('123').card.fandoms[0].name,'Тестовый фэндом');assert.equal(r.works.get('123').card.tags[0].name,'Ключевая метка');assert(r.works.get('123').card.summaryHtml.includes('<b>Сохранённое описание</b>'));
          assert(r.messages.filter(m=>m.action==='put').every(m=>!m.data.html.includes('<script')));
          await r.page.getByRole('button',{name:'Скачано'}).click();await r.page.waitForTimeout(100);assert(r.messages.some(m=>m.action==='open'&&m.data.work==='123'));assert.deepEqual(r.errors,[]);
          const saved=await setup(browser,{work:copy(r.works.get('123')),network:{online:false}});try {
            await saved.page.getByRole('button',{name:'Продолжить чтение',exact:true}).click();await saved.page.locator('#m3-fab').waitFor();
            assert.equal(await saved.page.locator('#content').getAttribute('data-audit-part'),'1');
            await nextViaUI(saved.page);assert.equal(await saved.page.locator('#content').getAttribute('data-audit-part'),'2');
            await nextViaUI(saved.page);assert.equal(await saved.page.locator('#content').getAttribute('data-audit-part'),'3');
            await returnToLibrary(saved.page);
            await saved.page.locator('.offline-book-icon').click();await saved.page.locator('#m3-book-card-root').waitFor();
            assert.equal(await saved.page.locator('.m3-card-work-title').textContent(),'Audit work');
            assert.equal(await saved.page.locator('.m3-card-creator-name').textContent(),'Author');
            assert.equal(await saved.page.getByText('Тестовый фэндом',{exact:true}).isVisible(),true);assert.equal(await saved.page.getByText('Ключевая метка',{exact:true}).isVisible(),true);assert.equal(await saved.page.getByText('Сохранённое описание',{exact:true}).isVisible(),true);
            await saved.page.getByRole('button',{name:'Список глав',exact:true}).click();
            await saved.page.getByRole('link',{name:'2. Part 2',exact:true}).click();await saved.page.locator('#m3-fab').waitFor();
            assert.equal(await saved.page.locator('#content').getAttribute('data-audit-part'),'2');
            assert.equal(saved.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,0);assert.deepEqual(saved.errors,[]);
          }finally { await saved.context.close(); }
        }finally{releaseFirst();release();await r.context.close();}
      });
      await t.test('single-part download saves the complete root response without requesting a separate chapter',async()=>{
        const r=await setup(browser,{noWork:true,initial:'https://ficbook.net/readfic/123',responseFor:async(route,url)=>{
          if(url.pathname==='/readfic/123'){await route.fulfill({contentType:'text/html',body:documentHtml(workCard().split('<ul')[0]+chapter(1,{navigation:false}).replace('<p>Paragraph 0','<span class="footnote" id="fn_1">Термин</span><p>Paragraph 0')+'<script>const textFootnotes='+JSON.stringify({fn_1:'<b>Сноска {текст} "цитата"</b>'})+';</script>')});return true;}return false;
        }});try{
          await r.page.getByRole('button',{name:'Скачать',exact:true}).click();await r.page.getByRole('button',{name:'Скачано',exact:true}).waitFor();
          assert.deepEqual(r.works.get('123').chapters.map(c=>c.id),['root']);assert.match(r.works.get('123').html.root,/Paragraph 0/);
          assert(r.works.get('123').html.root.includes('Сноска {текст}'));assert(r.works.get('123').html.root.includes('fn_1'));
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net'&&x.type!=='document').length,1);assert.deepEqual(r.errors,[]);
          const saved=await setup(browser,{work:copy(r.works.get('123')),initial:'http://127.0.0.1/offline.html?ficId=123'});try{
            await saved.page.locator('#m3-fab').waitFor();await saved.page.locator('a.part-footnote').click();
            await saved.page.getByRole('dialog').filter({hasText:'Сноска {текст}'}).waitFor();assert.deepEqual(saved.errors,[]);
          }finally{await saved.context.close();}
        }finally{await r.context.close();}
      });
      await t.test('cancellation during a native image releases ownership before its late response',async()=>{
        let release,arrive;const gate=new Promise(resolve=>{release=resolve;});const arrived=new Promise(resolve=>{arrive=resolve;});
        const r=await setup(browser,{noWork:true,initial:'https://ficbook.net/readfic/123',beforeNative:async message=>{if(message.action==='image'){arrive();await gate;}},responseFor:async(route,url)=>{
          const part=url.pathname.split('/')[3];if(part){await route.fulfill({contentType:'text/html',body:documentHtml(chapter(Number(part)).replace('<p>Paragraph 0','<img src="https://images.example.test/slow.png"><p>Paragraph 0'))});return true;}return false;
        }});try{
          await r.page.getByRole('button',{name:'Скачать',exact:true}).click();await arrived;
          await r.page.locator('.m3-offline-download').click();await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor({timeout:2000});
          assert(r.messages.some(m=>m.action==='download-control'&&m.data.op==='release'));
          assert.equal(r.works.get('123').status,'paused');release();await r.page.waitForTimeout(150);
          assert.equal(r.messages.filter(m=>m.action==='put'||m.action==='finish').length,0);
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/2').length,0);assert.deepEqual(r.errors,[]);
        }finally{release();await r.context.close();}
      });
      await t.test('download button pauses loading and resumes only missing chapters',async()=>{
        let thirdRequests=0;
        const r=await setup(browser,{initial:'https://ficbook.net/readfic/123',responseFor:async(route,url)=>{
          if(url.hostname==='ficbook.net'&&url.pathname==='/readfic/123/3'&&++thirdRequests===1)await new Promise(resolve=>setTimeout(resolve,500));return false;
        }});try{
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).click();
          await r.page.getByRole('button',{name:'Загрузка · 2 из 3. Приостановить загрузку',exact:true}).waitFor();
          assert.equal(await r.page.locator('.m3-offline-progress').textContent(),'Глава 2/3');
          await r.page.locator('.m3-offline-download').click();
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();
          assert.equal(await r.page.locator('.m3-offline-progress').isVisible(),false);
          await r.page.waitForTimeout(100);
          assert.equal(r.works.get('123').status,'paused');assert.deepEqual(Object.keys(r.works.get('123').html),['1','2']);
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).click();
          await r.page.getByRole('button',{name:'Скачано',exact:true}).waitFor();
          assert.equal(await r.page.locator('.m3-offline-progress').isVisible(),false);
          assert.deepEqual(r.messages.filter(m=>m.action==='put').map(m=>m.data.part),['3']);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('storage failure preserves saved chapters and allows explicit continuation',async()=>{
        let failOnce=true;
        const r=await setup(browser,{noWork:true,initial:'https://ficbook.net/readfic/123',nativeFailure:(action,data)=>{
          if(action==='put'&&data.part==='2'&&failOnce){failOnce=false;return 'Недостаточно места для загрузки';}return null;
        }});try{
          await r.page.getByRole('button',{name:'Скачать',exact:true}).click();await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();
          assert.deepEqual(Object.keys(r.works.get('123').html),['1']);assert.match(r.works.get('123').error,/Недостаточно места/);
          assert.equal(await r.page.locator('.m3-offline-progress').textContent(),'Нет места');assert.equal(await r.page.locator('.m3-offline-progress').isVisible(),true);
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/3').length,0);
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).click();await r.page.getByRole('button',{name:'Скачано',exact:true}).waitFor();
          assert.deepEqual(Object.keys(r.works.get('123').html),['1','2','3']);
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/1').length,1);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('manual continuation retains staged chapters and preserves the published copy until finish',async()=>{
        const work=storeSeed();work.status='complete';work.html[3]=chapter(3,{navigation:false});let failOnce=true;
        const r=await setup(browser,{work,initial:'https://ficbook.net/readfic/123',nativeFailure:(action,data)=>{
          if(action==='put'&&data.part==='2'&&failOnce){failOnce=false;return 'Обновление прервано';}return null;
        }});try{
          await r.page.locator('.m3-offline-download').waitFor();await r.page.evaluate(()=>FicbookDownloads.download('123',true));
          assert.equal(r.works.get('123').html[1],work.html[1]);assert.equal(r.works.get('123').status,'paused');
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).click();await r.page.getByRole('button',{name:'Скачано',exact:true}).waitFor();
          assert(r.messages.filter(m=>m.action==='begin').every(m=>m.data.update===true));
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123'&&x.type!=='document').length,2);
          assert.equal(r.messages.filter(m=>m.action==='put'&&m.data.part==='1').length,1);
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/1').length,1);
          assert.equal(r.works.get('123').status,'complete');assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('a delayed download request waits for foreground return',async()=>{
        let release,arrive;const gate=new Promise(resolve=>{release=resolve;});const arrived=new Promise(resolve=>{arrive=resolve;});
        const work=storeSeed();work.error='Ручная пауза';
        const r=await setup(browser,{work,initial:'https://ficbook.net/readfic/123',pendingDownload:{work:'123',update:false},beforeNative:async message=>{if(message.action==='pending-download'){arrive();await gate;}}});try{
          await arrived;
          await r.page.evaluate(()=>{window.__testHidden=true;Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__testHidden?'hidden':'visible'});document.dispatchEvent(new Event('visibilitychange'));});
          release();await r.page.waitForTimeout(300);assert.equal(r.messages.filter(m=>m.action==='begin').length,0);
          await r.page.evaluate(()=>{window.__testHidden=false;document.dispatchEvent(new Event('visibilitychange'));});
          await r.page.getByRole('button',{name:'Скачано'}).waitFor();
          assert.equal(r.messages.filter(m=>m.action==='begin').length,1);assert.deepEqual(r.errors,[]);
        }finally{release();await r.context.close();}
      });
      await t.test('429 pauses globally, preserves chapters and prevents retry after reload',async()=>{
        const requestGate={blockedMs:0,waitMs:0,busy:false};let denied=0;
        const r=await setup(browser,{noWork:true,requestGate,initial:'https://ficbook.net/readfic/123',responseFor:async(route,url)=>{
          if(url.pathname==='/readfic/123/2'){denied++;await route.fulfill({status:429,headers:{'Retry-After':'7200'},body:'Too many requests'});return true;}return false;
        }});try{
          await r.page.getByRole('button',{name:'Скачать',exact:true}).click();
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();await r.page.waitForTimeout(100);
          assert.deepEqual(Object.keys(r.works.get('123').html),['1']);assert.equal(requestGate.blockedMs,7200000);
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/3').length,0);
          await r.page.locator('.m3-offline-download').click();await r.page.waitForTimeout(150);assert.equal(denied,1);
          await r.page.reload({waitUntil:'domcontentloaded'});await r.page.locator('.m3-offline-download').waitFor();
          await r.page.locator('.m3-offline-download').click();await r.page.waitForTimeout(150);assert.equal(denied,1);
          assert.equal(r.messages.filter(x=>x.action==='download-control'&&x.data.op==='block').length,1);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('waiting cancels without HTTP or automatic foreground resume',async()=>{
        const requestGate={blockedMs:0,waitMs:10000,busy:false};const work=storeSeed();work.error='Загрузка приостановлена';
        const r=await setup(browser,{work,requestGate,initial:'https://ficbook.net/readfic/123'});try{
          await r.page.locator('.m3-offline-download').waitFor();await r.page.waitForTimeout(150);
          assert.equal(r.messages.filter(x=>x.action==='begin').length,0);
          await r.page.locator('.m3-offline-download').click();await r.page.getByRole('button',{name:'Загрузка · 2 из 3. Приостановить загрузку',exact:true}).waitFor();
          assert.equal(await r.page.locator('.m3-offline-progress').textContent(),'Глава 2/3');
          assert.equal(await r.page.locator('.m3-offline-progress').isVisible(),true);
          await r.page.locator('.m3-offline-download').click();
          await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();await r.page.waitForTimeout(100);
          assert.equal(await r.page.locator('.m3-offline-progress').isVisible(),false);
          await r.page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await r.page.waitForTimeout(150);
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net'&&x.type!=='document').length,0);
          assert.equal(r.messages.filter(x=>x.action==='download-control'&&x.data.op==='acquire').length,1);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('fresh root and repeated chapter images avoid duplicate image requests',async()=>{
        const r=await setup(browser,{noWork:true,initial:'https://ficbook.net/readfic/123',responseFor:async(route,url)=>{
          const part=url.pathname.split('/')[3];
          if(part){await route.fulfill({contentType:'text/html',body:documentHtml(chapter(Number(part)).replace('<p>Paragraph 0', '<img src="https://images.example.test/same.png"><p>Paragraph 0'))});return true;}return false;
        }});try{
          await r.page.getByRole('button',{name:'Скачать',exact:true}).click();await r.page.getByRole('button',{name:'Скачано',exact:true}).waitFor();
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123'&&x.type!=='document').length,1);
          assert.equal(r.messages.filter(x=>x.action==='image'&&x.data.url==='https://images.example.test/same.png').length,1);
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='images.example.test').length,0);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('native image server limit stops download without a fallback HTTP request',async()=>{
        const r=await setup(browser,{noWork:true,initial:'https://ficbook.net/readfic/123',imageResult:{limited:true,blockedMs:1800000},responseFor:async(route,url)=>{
          const part=url.pathname.split('/')[3];
          if(part){await route.fulfill({contentType:'text/html',body:documentHtml(chapter(Number(part)).replace('<p>Paragraph 0', '<img src="https://images.example.test/limited.png"><p>Paragraph 0'))});return true;}return false;
        }});try{
          await r.page.getByRole('button',{name:'Скачать',exact:true}).click();await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();
          assert.match(r.works.get('123').error,/Сервер ограничил/);
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/2').length,0);
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='images.example.test').length,0);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('another active native batch prevents archive requests',async()=>{
        const r=await setup(browser,{noWork:true,initial:'https://ficbook.net/readfic/123',requestGate:{busy:true,blockedMs:0,waitMs:0}});try{
          await r.page.getByRole('button',{name:'Скачать',exact:true}).click();await r.page.getByRole('button',{name:'Продолжить загрузку',exact:true}).waitFor();
          assert.equal(r.messages.filter(x=>x.action==='begin').length,0);
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net'&&x.type!=='document').length,0);
          assert.match(await r.page.locator('.m3-offline-download').getAttribute('title'),/Другая загрузка/);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('challenge response pauses download without replacing the saved chapter',async()=>{
        const r=await setup(browser,{initial:'https://ficbook.net/readfic/123',responseFor:async(route,url)=>{
          if(url.hostname==='ficbook.net'&&url.pathname==='/readfic/123/3'){await route.fulfill({contentType:'text/html',body:'<h1>Проверка доступа</h1>'});return true;}
        }});try{
          await r.page.locator('.m3-offline-download').waitFor();await r.page.locator('.m3-offline-download').click();
          await r.page.getByRole('button',{name:'Продолжить загрузку'}).waitFor();assert.equal(r.works.get('123').status,'paused');assert.equal(Object.keys(r.works.get('123').html).length,2);assert.match(r.works.get('123').error,/Сервер ограничил|текст главы/);assert.deepEqual(r.errors,[]);
          await r.page.waitForTimeout(100);await r.page.locator('.m3-offline-download').click();await r.page.waitForTimeout(100);
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/3').length,1);
        }finally{await r.context.close();}
      });
      await t.test('failure before an update begins preserves the complete copy',async()=>{
        const work=storeSeed(true);
        const r=await setup(browser,{work,initial:'https://ficbook.net/readfic/123',responseFor:async(route,url)=>{
          if(url.hostname==='ficbook.net'&&url.pathname==='/readfic/123'&&route.request().resourceType()!=='document'){await route.fulfill({contentType:'text/html',body:'<h1>Проверка доступа</h1>'});return true;}
        }});try{
          await r.page.locator('.m3-offline-download').waitFor();
          await r.page.evaluate(()=>FicbookDownloads.download('123',true));
          assert.equal(r.works.get('123').status,'complete');assert.equal(r.works.get('123').html.root,work.html.root);
          assert.equal(r.messages.filter(m=>['begin','put','cancel','pause'].includes(m.action)).length,0);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('online home adds one header download shortcut and imports newer offline continuation',async()=>{
        const work=storeSeed();work.progress={updated:Date.now(),values:{fic_last_active_123:'2',fic_pos_123_2:'0.6'}};
        const r=await setup(browser,{work,initial:'https://ficbook.net/'});try{
          await r.page.locator('#m3-downloads-button').waitFor();await r.page.locator('.m3-resume-card').waitFor();
          assert.equal(await r.page.locator('#m3-bottom-nav a').count(),3);
          assert.equal(await r.page.locator('#m3-search-row').evaluate(node=>node.lastElementChild.id),'m3-downloads-button');
          await r.page.evaluate(()=>{const slot=document.querySelector('#m3-notifications-slot .d-contents');const bell=document.createElement('button');bell.className='btn-top-bar';bell.textContent='Уведомления';bell.onclick=()=>window.nativeBellClicks=(window.nativeBellClicks||0)+1;slot.appendChild(bell);});
          await r.page.waitForFunction(()=>document.getElementById('m3-search-row').lastElementChild.id==='m3-downloads-button');
          await r.page.getByRole('button',{name:'Уведомления',exact:true}).click();assert.equal(await r.page.evaluate(()=>window.nativeBellClicks),1);
          assert.match(await r.page.locator('.m3-resume-card').getAttribute('href'),/123\/2/);assert.match(await r.page.locator('.m3-resume-card').textContent(),/Part 2/);
          await r.page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await r.page.waitForTimeout(100);
          assert.equal(await r.page.locator('#m3-downloads-button').count(),1);
          await r.page.locator('#m3-downloads-button').click();await r.page.waitForTimeout(100);assert(r.messages.some(m=>m.action==='open'));assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('site button keeps offline errors visible and opens only a prepared homepage',async()=>{
        let release,arrive;const gate=new Promise(resolve=>{release=resolve;});const arrived=new Promise(resolve=>{arrive=resolve;});
        const r=await setup(browser,{noWork:true,network:{online:false},responseFor:async(route,url)=>{
          if(url.hostname==='ficbook.net'&&url.pathname==='/'){arrive();await gate;}return false;
        }});try{
          await r.page.getByRole('heading',{name:'Скачанное',exact:true}).waitFor();
          const site=r.page.getByRole('button',{name:'Вернуться на сайт',exact:true});await site.waitFor();assert.equal(await site.isDisabled(),false);
          assert.equal(await r.page.getByRole('button',{name:'Назад',exact:true}).count(),0);
          assert.equal(await r.page.getByRole('button',{name:'Повторить',exact:true}).count(),0);
          assert.match(await r.page.getByRole('status').textContent(),/Нет подключения/);
          const initial=r.page.url();await site.click();await r.page.getByRole('alert').filter({hasText:'Нет подключения'}).waitFor();
          assert.equal(await r.page.locator('.offline-library > [role="alert"],.offline-library > [role="status"]').count(),1);
          assert.equal(await r.page.locator('.offline-network-status.offline-error').count(),1);
          assert.equal(r.page.url(),initial);assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,0);
          assert.equal(r.messages.filter(m=>m.action==='online').length,0);
          r.network.online=true;await r.page.evaluate(()=>window.__sendNative({type:'network-state',online:true}));await r.page.waitForTimeout(100);
          assert.equal(await r.page.getByRole('alert').count(),0);
          assert.equal(await r.page.locator('.offline-library > [role="status"]').count(),1);
          assert.equal(await site.count(),0);
          const back=r.page.getByRole('button',{name:'Назад',exact:true});await back.waitFor();
          const backBox=await back.boundingBox(),titleBox=await r.page.getByRole('heading',{name:'Скачанное',exact:true}).boundingBox();
          assert(backBox.x+backBox.width<=titleBox.x);assert.equal(backBox.width,40);assert.equal(backBox.height,40);
          assert.equal(await back.isDisabled(),false);assert.equal(r.page.url(),initial);assert.equal(await r.page.locator('nav').count(),0);
          await back.click();await arrived;assert.equal(await back.isDisabled(),true);assert.equal(await back.getAttribute('aria-busy'),'true');
          assert.equal(await r.page.getByRole('alert').count(),0);assert.equal(await r.page.locator('.offline-library > [role="status"]').count(),1);
          assert.equal(await back.locator('svg').count(),1);assert.equal(r.page.url(),initial);
          await back.evaluate(b=>{b.click();b.click();});assert.equal(r.messages.filter(m=>m.action==='check-site').length,2);
          assert.equal(r.messages.filter(m=>m.action==='online').length,0);release();
          await r.page.waitForFunction(()=>document.querySelector('[data-online-site]')?.getAttribute('aria-busy')==='false');
          assert.equal(await r.page.locator('.offline-library > [role="alert"],.offline-library > [role="status"]').count(),1);
          assert(r.messages.some(m=>m.action==='online'&&m.data.path==='/'&&m.data.ticket));
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,1);
          await back.click();await r.page.waitForFunction(()=>document.querySelector('[data-online-site]')?.getAttribute('aria-busy')==='false');
          assert.equal(r.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,1);assert.deepEqual(r.errors,[]);
          r.network.online=false;await r.page.evaluate(()=>window.__sendNative({type:'network-state',online:false}));await site.waitFor();
          assert.equal(await back.count(),0);assert.equal(await r.page.locator('.offline-network-status').count(),1);
        }finally{release();await r.context.close();}
        const restored=await setup(browser,{restoredSite:true});try {
          await restored.page.getByRole('button',{name:'Назад',exact:true}).click();
          await restored.page.waitForFunction(()=>document.querySelector('[data-library-back]')?.getAttribute('aria-busy')==='false');
          assert.equal(restored.messages.filter(m=>m.action==='back-site').length,1);
          assert.equal(restored.messages.filter(m=>m.action==='check-site'||m.action==='online').length,0);
          assert.equal(restored.requests.filter(x=>new URL(x.url).hostname==='ficbook.net').length,0);assert.deepEqual(restored.errors,[]);
        }finally { await restored.context.close(); }
      });
      for(const scenario of [{name:'site errors keep the downloaded library open',state:'error',status:503,body:homeBody().replace('<p>Home</p>','<h1>Сайт временно недоступен</h1>')},
        {name:'login landing stays usable when returning to the website',state:'ready',login:true},
        {name:'site verification can be opened instead of being mistaken for a network error',state:'challenge',status:200,body:'<h1>Проверка доступа</h1><form id="challenge-form"><input></form>'}]) {
        await t.test(scenario.name,async()=>{
          const r=await setup(browser,{responseFor:async(route,url)=>{
            if(scenario.login&&url.hostname==='ficbook.net') {
              if(url.pathname==='/'){await route.fulfill({contentType:'text/html',body:documentHtml('<script>history.replaceState(null,"","/login");</script>'+homeBody().replace('<p>Home</p>','<form><input aria-label="Логин"></form>'))});return true;}
            }
            if(url.hostname==='ficbook.net'&&url.pathname==='/'){await route.fulfill({status:scenario.status,contentType:'text/html',body:documentHtml(scenario.body)});return true;}return false;
          }});try{
            const initial=r.page.url();await r.page.getByRole('button',{name:'Назад',exact:true}).click();
            await r.page.waitForFunction(()=>document.querySelector('[data-online-site]')?.getAttribute('aria-busy')==='false');
            assert.equal(r.page.url(),initial);assert.equal(await r.page.locator('.offline-work').count(),1);
            assert(r.messages.some(m=>m.type==='home-state-result'&&m.state===scenario.state),JSON.stringify({states:r.messages.filter(m=>m.type==='home-state-result'),errors:await r.page.locator('.offline-error').allTextContents()}));
            if(scenario.state==='error'){await r.page.getByRole('alert').filter({hasText:'Сайт временно недоступен'}).waitFor();assert.equal(r.messages.filter(m=>m.action==='online').length,0);}
            else {assert(r.messages.some(m=>m.action==='online'&&m.data.ticket));assert.equal(await r.page.getByRole('alert').count(),0);}
            assert.deepEqual(r.errors,[]);
          }finally{await r.context.close();}
        });
      }
      await t.test('an obsolete site check cannot open the website over the offline reader',async()=>{
        let release,arrive;const gate=new Promise(resolve=>{release=resolve;});const arrived=new Promise(resolve=>{arrive=resolve;});
        const r=await setup(browser,{beforeNative:async message=>{if(message.action==='check-site'){arrive();await gate;}}});try{
          await r.page.getByRole('button',{name:'Назад',exact:true}).click();await arrived;
          await r.page.getByRole('button',{name:'Продолжить чтение',exact:true}).click();await r.page.locator('#m3-fab').waitFor();const initial=r.page.url();
          release();await r.page.waitForTimeout(300);
          assert.equal(r.page.url(),initial);assert.equal(r.messages.filter(m=>m.action==='online').length,0);
          assert.equal(await r.page.locator('#m3-bottom-nav,[data-online-site]').count(),0);assert.deepEqual(r.errors,[]);
        }finally{release();await r.context.close();}
      });
      await t.test('network restoration and a separately prepared home preserve the offline reader and its position',async()=>{
        const r=await setup(browser,{initial:'http://127.0.0.1/offline.html?ficId=123&partId=1',network:{online:false}});try{
          await r.page.locator('#m3-fab').waitFor();await scrollToFraction(r.page,.4);await r.page.waitForTimeout(300);const initial=r.page.url();
          r.network.online=true;await r.page.evaluate(()=>window.__sendNative({type:'network-state',online:true}));
          const background=await r.context.newPage();await background.goto('https://ficbook.net/',{waitUntil:'domcontentloaded'});await background.locator('#m3-bottom-nav').waitFor();
          assert.equal(await background.locator('#m3-bottom-nav a').count(),3);assert.equal(await background.locator('#m3-downloads-button').count(),1);
          assert.equal(r.page.url(),initial);assert.equal(await r.page.locator('#m3-bottom-nav,.offline-nav,#m3-downloads-button').count(),0);
          const pct=await r.page.evaluate(()=>scrollY/(document.documentElement.scrollHeight-innerHeight));assert(Math.abs(pct-.4)<.035,pct);
          await background.close();await returnToLibrary(r.page);
          await r.page.getByRole('button',{name:'Назад',exact:true}).click();
          await r.page.waitForFunction(()=>document.querySelector('[data-online-site]')?.getAttribute('aria-busy')==='false');
          assert(r.messages.some(m=>m.action==='online'&&m.data.path==='/'&&m.data.ticket));assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('failed online chapter keeps the current text and retries in place',async()=>{
        let attempts=0;const r=await setup(browser,{initial:'https://ficbook.net/readfic/123/2',responseFor:async(route,url)=>{
          if(url.hostname==='ficbook.net'&&url.pathname==='/readfic/123/3'&&++attempts===1){await route.abort();return true;}return false;
        }});try{
          await r.page.locator('#m3-fab').waitFor();await nextViaUI(r.page);
          await r.page.getByRole('alert').waitFor();assert.equal(await r.page.locator('#content').getAttribute('data-audit-part'),'2');assert.equal(new URL(r.page.url()).pathname,'/readfic/123/2');
          const retry=r.page.getByRole('button',{name:'Повторить',exact:true});
          assert.deepEqual(await retry.evaluate(node=>{const css=getComputedStyle(node);return {background:css.backgroundColor,color:css.color,minHeight:css.minHeight,radius:css.borderRadius};}),{background:'rgb(208, 188, 255)',color:'rgb(56, 30, 114)',minHeight:'48px',radius:'24px'});
          for(const width of [320,390]) { await r.page.setViewportSize({width,height:844}); const box=await r.page.getByRole('alert').boundingBox();assert(box.x>=0&&box.x+box.width<=width);assert((await retry.boundingBox()).height>=48); }
          await r.page.evaluate(()=>{document.getElementById('ficbook-m3-reader-styles').sheet.disabled=true;});
          assert.equal(await retry.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(208, 188, 255)');
          await r.page.evaluate(()=>{document.getElementById('ficbook-m3-reader-styles').sheet.disabled=false;});
          await r.page.getByRole('button',{name:'Скачанное',exact:true}).click();assert(r.messages.some(m=>m.action==='open'));
          await r.page.getByRole('button',{name:'Повторить',exact:true}).click();await r.page.waitForFunction(()=>document.querySelector('#content')?.getAttribute('data-audit-part')==='3');
          assert.equal(await r.page.getByRole('alert').count(),0);assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/3'&&x.type==='document').length,0);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('online reader falls back to a saved chapter after a failed fetch without full navigation',async()=>{
        const r=await setup(browser,{initial:'https://ficbook.net/readfic/123/1',responseFor:async(route,url)=>{
          if(url.hostname==='ficbook.net'&&url.pathname==='/readfic/123/2'){await route.abort();return true;}
        }});try{
          await r.page.locator('#m3-fab').waitFor();await nextViaUI(r.page);assert.equal(await r.page.locator('#content').getAttribute('data-audit-part'),'2');
          assert.equal(r.requests.filter(x=>new URL(x.url).pathname==='/readfic/123/2'&&x.type==='document').length,0);assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('reset of a different chapter persists natively without disturbing the current reader',async()=>{
        const work=storeSeed();work.progress={updated:Date.now(),values:{fic_pos_123_2:'0.8',fic_anchor_123_2:'{}'}};
        const r=await setup(browser,{work,initial:'https://ficbook.net/readfic/123/1'});try{
          await r.page.locator('#m3-fab').waitFor();await r.page.waitForFunction(()=>localStorage.getItem('fic_pos_123_2')==='0.8'&&!FicbookDownloads.restoringProgress());
          await r.page.evaluate(()=>window.__audit.clearChapterProgress('123','2'));await r.page.waitForTimeout(250);
          assert.equal(r.works.get('123').progress.values.fic_pos_123_2,null);assert.equal(r.works.get('123').progress.values.fic_anchor_123_2,null);
          assert.equal(await r.page.locator('#content').getAttribute('data-audit-part'),'1');assert.deepEqual(r.errors,[]);
        }finally{await r.context.close();}
      });
      await t.test('reader settings are shared across works and old per-work snapshots cannot overwrite them',async()=>{
        const preferences={value:JSON.stringify({fontSize:20}),updated:Date.now()};
        const first=await setup(browser,{preferences,initial:'https://ficbook.net/readfic/123/1'});
        try{await first.page.locator('#m3-fab').waitFor();await first.page.waitForTimeout(250);await first.page.evaluate(()=>window.__audit.settings.set('fontSize',25));await first.page.waitForTimeout(350);assert.equal(JSON.parse(preferences.value).fontSize,25);assert.deepEqual(first.errors,[]);}finally{await first.context.close();}
        const work=storeSeed(true);work.id='456';work.progress={updated:Date.now()+10,values:{ficbook_m3_settings:JSON.stringify({fontSize:12})}};
        const second=await setup(browser,{work,preferences,initial:'http://127.0.0.1/offline.html?ficId=456'});
        try{await second.page.locator('#m3-fab').waitFor();assert.equal(await second.page.evaluate(()=>JSON.parse(localStorage.getItem('ficbook_m3_settings')).fontSize),25);assert.deepEqual(second.errors,[]);}finally{await second.context.close();}
      });
    }finally{await browser.close();}
  });
}
