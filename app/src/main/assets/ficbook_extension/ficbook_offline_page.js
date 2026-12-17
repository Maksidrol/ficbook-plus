(() => {
    'use strict';
    // Extension URLs can have an opaque (`null`) origin. Keep their real scheme,
    // authority and resource path instead of concatenating location.origin.
    const pageUrl = new URL(location.href);
    const libraryPage = new URL('offline.html',pageUrl);
    const token = pageUrl.searchParams.get('native');
    if (token) libraryPage.searchParams.set('native',token);
    let libraryQuery = (pageUrl.searchParams.get('q') || '').slice(0,200);
    const initialOffset = Number(pageUrl.searchParams.get('offset'));
    let libraryOffset = Number.isSafeInteger(initialOffset) && initialOffset >= 0 && initialOffset <= 2147483600 ? Math.floor(initialOffset/40)*40 : 0;
    let libraryUrl = libraryPage.href;
    const searchText = value => String(value || '').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[\s\u00a0\u202f]+/g,' ').trim();
    function updateLibraryUrl(writeHistory = true) {
        const url = new URL(libraryPage);
        if (libraryQuery.trim()) url.searchParams.set('q',libraryQuery);
        if (libraryOffset) url.searchParams.set('offset',String(libraryOffset));
        libraryUrl = url.href;
        if (writeHistory && !route()) history.replaceState(null,'',libraryUrl);
    }
    // Reader/card links keep the query too, so returning restores the same results.
    updateLibraryUrl(false);
    const identifier = /^(?:\d{1,20}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
    const rpc = (action, data) => FicbookCore.requestNative(action, data);
    const localUrl = (work, part = 'root') => {
        const url=new URL(libraryUrl); url.searchParams.set('ficId',work);
        if (part && part !== 'root') url.searchParams.set('partId',part);
        return url.href;
    };
    const workUrl = work => { const url=new URL(localUrl(work)); url.searchParams.set('view','card'); return url.href; };
    const isLocal = url => url.protocol===libraryPage.protocol && url.host===libraryPage.host && url.pathname===libraryPage.pathname && !url.username && !url.password;
    function route(value = location.href) {
        let url; try { url = new URL(value, location.href); } catch (_) { return null; }
        if (isLocal(url)) {
            const ficId = url.searchParams.get('ficId'), partId = url.searchParams.get('partId');
            return identifier.test(ficId || '') && (!partId || identifier.test(partId)) ? { ficId, partId, url:url.href, card:url.searchParams.get('view')==='card' } : null;
        }
        if (!['http:','https:'].includes(url.protocol) || url.hostname!=='ficbook.net' || url.username || url.password) return null;
        const match = url.pathname.match(/^\/readfic\/([^/]+)(?:\/([^/]+))?\/?$/);
        return match && identifier.test(match[1]) && (!match[2] || identifier.test(match[2])) ? { ficId:match[1], partId:match[2] || null, url:localUrl(match[1], match[2]) } : null;
    }
    function resolve(value, base = location.href) {
        // Library downloads parse online documents; only the local reader rewrites chapter links.
        if (!route() && globalThis.FicbookDownloads?.currentDownload()) return null;
        let url; try { url = new URL(value, base); } catch (_) { return null; }
        const parsed = route(url.href);
        return parsed ? localUrl(parsed.ficId, parsed.partId || 'root') + url.hash : null;
    }
    async function fetchHtml(value, { signal } = {}) {
        if (signal?.aborted) throw new DOMException('Отменено', 'AbortError');
        const parsed = route(value); if (!parsed) throw new Error('Неизвестная глава');
        const result = await rpc('chapter', { work:parsed.ficId, part:parsed.partId || 'root' });
        if (signal?.aborted) throw new DOMException('Отменено', 'AbortError');
        const href = localUrl(parsed.ficId, parsed.partId || 'root');
        const html = DOMPurify.sanitize(result.html, { FORBID_TAGS:['script','style','iframe','form','object','embed','svg','math'], FORBID_ATTR:['style','srcset'] });
        const doc = globalThis.FicbookDownloads.chapterDocument(result, result.part, html, href);
        doc.querySelectorAll('a[href]').forEach(a => { a.removeAttribute('target'); const href = resolve(a.getAttribute('href'), hrefBase(doc)); if (href) a.href = href; });
        return { doc, html:doc.documentElement.outerHTML, url:href };
    }
    const hrefBase = doc => FicbookCore.documentUrl(doc);
    let offlineCardInfo = null;
    let sourceReady = false, mountReader = null, readerFailure = null, readerAssets = null;
    function presentationReady(ticket = null) {
        document.documentElement.removeAttribute('data-offline-pending');
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            .then(() => rpc('presentation-ready',{url:location.href,ticket})).catch(() => {});
    }
    function localChapters(work) {
        return work.chapters.map((chapter,index)=>({index:index+1,title:chapter.title,partId:chapter.id,href:localUrl(work.id,chapter.id),info:chapter.saved ? '' : 'Не скачана',saved:chapter.saved}));
    }
    globalThis.FicbookOffline = Object.freeze({ route, resolve, fetchHtml, get libraryUrl(){return libraryUrl;}, workUrl, cardInfo:()=>offlineCardInfo,
        sourceReady:()=>sourceReady, registerReader:(mount,fail)=>{mountReader=mount;readerFailure=fail;}, presentationReady,
        holdPresentation:async()=>{try{return (await rpc('presentation-hold',{url:location.href})).ticket;}catch(_){return null;}},
        chapters:async ficId=>localChapters(await rpc('work',{work:ficId})), openReading:navigate });
    function element(tag, text, className) { const node = document.createElement(tag); if (text) node.textContent = text; if (className) node.className = className; return node; }
    function button(text, action) { const node = element('button', text, 'offline-page-button'); node.type = 'button'; node.addEventListener('click', () => { Promise.resolve().then(action).catch(error => showError(error.message)); }); return node; }
    const actionPaths = Object.freeze({
        read:'M8 5v14l11-7z',
        back:'M19 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.42-1.41L7.83 13H19v-2z',
        download:'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
        refresh:'M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8S7.58 20 12 20c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
        pause:'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
        clear:'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
        delete:'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zm3-9h2v8H9v-8zm4 0h2v8h-2v-8zm3.5-6-1-1h-5l-1 1H5v2h14V4z'
    });
    function actionButton(label, icon, action) {
        const node = button(null,action); node.classList.add('offline-icon-button'); node.setAttribute('aria-label',label); node.title = label;
        const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true'); svg.setAttribute('focusable','false');
        const path = document.createElementNS(svg.namespaceURI,'path'); path.setAttribute('d',actionPaths[icon]); svg.appendChild(path); node.appendChild(svg);
        return node;
    }
    function showError(text) {
        readerFailure?.();
        document.getElementById('m3-anti-fouc-shield')?.remove();
        void presentationReady();
        document.querySelector('.offline-startup')?.remove();
        if (document.querySelector('.offline-network-status')) { document.querySelector('.offline-library-results')?.setAttribute('aria-busy','false'); libraryError=text; paintLibraryMessage(); return; }
        const box = document.querySelector('.offline-error') || document.querySelector('.offline-library > [role="status"]') || element('p'); box.setAttribute('role','alert'); box.className = 'offline-error'; box.textContent = text;
        if (!box.isConnected) { const connection=document.querySelector('.offline-network-status'); if (connection) connection.after(box); else document.body.appendChild(box); }
    }
    async function navigate(work, part) {
        const saved=await rpc('work',{work});
        const explicit=!!part;
        if (!explicit && saved.resumeMissing) throw new Error('Сохранённая глава отсутствует в работе');
        const target=part || saved.resumePart;
        if (!saved.chapters.some(ch=>ch.id===target && ch.saved)) throw new Error(explicit ? 'Глава ещё не скачана' : 'Глава продолжения ещё не скачана');
        const href=localUrl(work,target);
        FicbookCore.setNavigationIntent(href,{fresh:explicit || !saved.hasResume,pct:explicit ? null : FicbookCore.clampPct(saved.progress?.values?.['fic_pos_'+work+'_'+target] || 0)});
        location.href=href;
    }
    let networkOnline = false, networkKnown = false, libraryEmpty = false, libraryError = null, libraryTotal = 0;
    function paintLibraryMessage() {
        const status=document.querySelector('.offline-network-status'); if (!status) return;
        status.setAttribute('role',libraryError ? 'alert' : 'status'); status.classList.toggle('offline-error',!!libraryError);
        const unreadable=document.querySelector('.offline-work') && !document.querySelector('.offline-continue:not(:disabled)');
        const searching=document.querySelector('.offline-library-results')?.getAttribute('aria-busy')==='true';
        status.textContent=libraryError || (checkingSite ? 'Проверяем доступность сайта…' : searching ? 'Поиск…' : searchText(libraryQuery) ?
            (libraryEmpty ? 'Ничего не найдено. Попробуйте другое название или автора.' : 'Найдено работ: '+libraryTotal+'. Доступно без интернета.') : unreadable ? 'После скачивания работу можно читать без интернета.' : !networkKnown ? 'Проверяем подключение…' : libraryEmpty ?
            (networkOnline ? 'Пока нет скачанных работ. Откройте работу на сайте и нажмите «Скачать».' : 'Нет подключения. Скачанных работ пока нет.') : networkOnline ?
            'Работы доступны без интернета.' : 'Нет подключения. Скачанное доступно без интернета.');
    }
    function updateNetwork(online) {
        const wasOnline=networkOnline;
        networkOnline = online === true; networkKnown=true;
        if (!wasOnline && networkOnline && libraryError?.startsWith('Нет подключения')) libraryError=null;
        if (route()) return;
        paintSiteButton();
        paintLibraryMessage();
    }
    let checkingSite = false;
    function paintSiteButton() {
        const back=document.querySelector('[data-library-back]');
        if (back) { back.disabled=checkingSite; back.setAttribute('aria-busy',String(checkingSite)); }
    }
    async function visitSite(back) {
        if (checkingSite) return;
        const sourceUrl=location.href;
        const current=()=>location.href===sourceUrl && back.isConnected && !route();
        checkingSite=true; libraryError=null; paintSiteButton(); paintLibraryMessage();
        try {
            const previous=await rpc('back-site');
            if (!current()) return;
            if (previous.ready && previous.ticket) {
                await rpc('online',{path:'/',ticket:previous.ticket}); return;
            }
            const result=await rpc('check-site');
            if (!current()) return;
            if (!result.ready || !result.ticket) throw new Error('Не удалось открыть главную страницу сайта');
            await rpc('online',{path:'/',ticket:result.ticket});
        } catch (error) {
            if (current()) showError(error.message);
        } finally { checkingSite=false; paintSiteButton(); paintLibraryMessage(); }
    }
    window.addEventListener('ficbook-network-state', event => updateNetwork(event.detail));
    FicbookCore.registerBackHandler(()=>{
        if (route()) return false;
        const back=document.querySelector('[data-library-back]'); if (!back) return false;
        if (!checkingSite) void visitSite(back);
        return true;
    });
    let libraryRequest = 0, downloaderAssets = null, startingDownload = null, searchTimer = null;
    function searchLibrary(value, immediate = false) {
        libraryQuery=value.slice(0,200); libraryOffset=0; libraryRequest++;
        clearTimeout(searchTimer); updateLibraryUrl();
        document.querySelector('[data-clear-search]').hidden=!libraryQuery;
        document.querySelector('.offline-library-results')?.setAttribute('aria-busy','true');
        libraryError=null;paintLibraryMessage();
        const refresh=()=>{searchTimer=null;void library(0).catch(error=>showError(error.message));};
        if (immediate) refresh(); else searchTimer=setTimeout(refresh,200);
    }
    const downloadStates = new Map();
    function paintDownloads() {
        const shared = FicbookCore.backgroundDownloadState();
        if (shared?.work && shared.revision >= (downloadStates.get(shared.work)?.revision ?? -1)) downloadStates.set(shared.work,{...shared,text:shared.stopping ? 'Приостановка…' : shared.state==='paused' && !shared.error ? 'Загрузка приостановлена' : globalThis.FicbookDownloads.progressText(shared.saved,shared.total,shared.error)});
        const busy = startingDownload || globalThis.FicbookDownloads.currentDownload()?.work;
        document.querySelectorAll('.offline-work[data-work]').forEach(card => {
            const id=card.dataset.work, state=downloadStates.get(id), own=busy===id;
            const savedInfo=card.querySelector('.offline-save-info');if(savedInfo)savedInfo.style.visibility=own ? 'hidden' : '';
            const progress=card.querySelector('.offline-download-status');
            if (state) { progress.hidden=state.state==='complete'; progress.textContent=state.text || 'Скачивание'; progress.classList.toggle('offline-error',!!state.error); }
            const read=card.querySelector('.offline-continue');
            if (!own && read.disabled && read.title && !state?.error) { progress.textContent=read.title; progress.hidden=false; }
            const action=card.querySelector('[data-download-action]');
            const label=own ? 'Приостановить' : action.dataset.idleLabel;
            action.setAttribute('aria-label',label); action.title=label;
            action.querySelector('path').setAttribute('d',actionPaths[own ? 'pause' : action.dataset.idleIcon]);
            action.disabled=!!startingDownload || !!busy && !own || own && state?.stopping===true;
            card.querySelector('[data-delete-action]').disabled=!!busy;
        });
    }
    async function startDownload(work) {
        if (globalThis.FicbookDownloads.currentDownload()?.work===work.id) { globalThis.FicbookDownloads.pauseDownload(work.id); return; }
        if (startingDownload || globalThis.FicbookDownloads.currentDownload()) return;
        startingDownload=work.id; downloadStates.set(work.id,{text:'Скачивание'}); paintDownloads();
        try {
            if (FicbookCore.backgroundDownloadsAvailable()) { await globalThis.FicbookDownloads.download(work.id,work.status==='complete' || work.update===true || (FicbookCore.backgroundDownloadState()?.work===work.id && FicbookCore.backgroundDownloadState().update===true),work); return; }
            if (!downloaderAssets) downloaderAssets=loadScript('ficbook_reader.js').catch(error=>{downloaderAssets=null;throw error;});
            await downloaderAssets;
            const update=work.status==='complete' || work.update===true;
            const known=await rpc(update ? 'download-state' : 'work',{work:work.id,token:''});
            startingDownload=null;
            await globalThis.FicbookDownloads.download(work.id,update,known);
        } catch (error) { downloadStates.set(work.id,{error:error.message,text:error.message}); }
        finally { startingDownload=null; paintDownloads(); }
    }
    window.addEventListener('ficbook-download-status',event=>{
        const state=event.detail; if (!state.work || route()) return;
        const previous=downloadStates.get(state.work);
        downloadStates.set(state.work,{...state,text:state.state==='complete' ? 'Скачано' : state.state==='paused' && !state.error ? 'Загрузка приостановлена' : state.text});
        paintDownloads(); paintLibraryMessage();
        const card=document.querySelector('.offline-work[data-work="'+state.work+'"]');
        if (((state.state==='complete' || state.state==='paused') && state.busy!==true) ||
            (state.stored && !previous?.stored && (!card || card.dataset.pending==='true')) ||
            (state.saved>(previous?.saved || 0) && card?.querySelector('.offline-continue')?.disabled)) void library(libraryOffset).catch(error=>showError(error.message));
    });
    async function library(offset = libraryOffset) {
        clearTimeout(searchTimer); searchTimer=null;
        libraryOffset=offset;
        const request = ++libraryRequest;
        const query=libraryQuery;
        let result;
        try { result = await rpc('list', { offset, query }); }
        catch (error) { if (request !== libraryRequest || route()) return; throw error; }
        if (request !== libraryRequest || route()) return;
        if (result.libraryTotal===0 && libraryQuery) {
            libraryQuery='';
            const input=document.querySelector('.offline-search input'); if (input) input.value='';
            return library(0);
        }
        if (offset>0 && offset>=result.total) return library(result.total ? Math.floor((result.total-1)/40)*40 : 0);
        const pageCount=result.works.length;
        const shared=FicbookCore.backgroundDownloadState();
        if (offset===0 && shared?.work && !shared.stored && searchText(shared.title).includes(searchText(query)) && !result.works.some(work=>work.id===shared.work)) result.works.unshift({id:shared.work,title:shared.title || 'Скачивание фанфика',saved:shared.saved || 0,chapterCount:shared.total || 0,bytes:0,status:shared.busy ? 'downloading' : 'paused',error:shared.error || '',pending:true,update:shared.update===true,resumePart:''});
        if (request !== libraryRequest) return;
        libraryEmpty=result.works.length===0; libraryTotal=result.total+result.works.length-pageCount; libraryError=null;
        const mounted=document.querySelector('.offline-library:not(.offline-startup)');
        const main = mounted || element('main', null, 'offline-library');
        if (!mounted) {
        const header = element('header',null,'offline-library-header');
        const back=actionButton('Назад','back',()=>visitSite(back)); back.dataset.libraryBack=''; header.appendChild(back);
        header.appendChild(element('h1','Скачанное'));
        main.appendChild(header);
        const search=element('div',null,'offline-search');
        const input=element('input'); input.type='search'; input.maxLength=200; input.value=libraryQuery; input.placeholder='Название или автор'; input.setAttribute('aria-label','Поиск скачанных работ'); input.autocomplete='off'; input.spellcheck=false; input.setAttribute('autocapitalize','none'); input.enterKeyHint='search';
        input.addEventListener('input',()=>searchLibrary(input.value));
        input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();searchLibrary(input.value,true);}});
        const clear=actionButton('Очистить поиск','clear',()=>{input.value='';input.focus();searchLibrary('',true);}); clear.dataset.clearSearch=''; clear.hidden=!libraryQuery;
        search.append(input,clear); main.appendChild(search);
        const connection = element('p',null,'offline-network-status offline-meta'); connection.setAttribute('role','status'); main.appendChild(connection);
        }
        const results=element('div',null,'offline-library-results'); results.setAttribute('aria-busy','false');
        // Preserve the database order across pages, including works without reading progress.
        for (const work of result.works) {
            const card = element('article', null, 'offline-work'), header = element('div', null, 'offline-work-header');
            card.dataset.work=work.id;card.dataset.pending=String(work.pending===true);
            card.addEventListener('click',event=>{ if (!work.pending && !event.target.closest('button,a,summary,details')) location.href=workUrl(work.id); });
            if (work.cover) { const img = element('img'); img.src = work.cover; img.alt = ''; img.className = 'offline-cover'; header.appendChild(img); }
            else { const cover = element('div',null,'offline-book-icon'); cover.appendChild(FicbookCore.createBookIcon()); header.appendChild(cover); }
            const info = element('div',null,'offline-work-info'), title=element('h2');
            const link=element('a',work.title,'offline-work-title'); if (!work.pending) link.href=workUrl(work.id);else link.setAttribute('aria-disabled','true'); title.appendChild(link); info.appendChild(title);
            if (work.author) info.appendChild(element('p',work.author,'offline-meta'));
            if (!work.pending) info.appendChild(element('p', work.saved + ' из ' + work.chapterCount + ' глав · ' + (work.bytes/1024/1024).toFixed(1) + ' МБ', 'offline-meta offline-save-info'));
            const progress=element('p',work.status !== 'complete' ? (work.hasCompleteCopy ? 'Обновление не завершено' : 'Загрузка не завершена') + (work.error ? ': ' + work.error : '') : '', 'offline-meta offline-download-status');
            progress.setAttribute('role','status'); progress.setAttribute('aria-live','polite'); progress.hidden=work.status==='complete'; info.appendChild(progress);
            header.appendChild(info); card.appendChild(header);
            if (work.description) { const details = element('details'); details.appendChild(element('summary','Описание')); details.appendChild(element('p',work.description,'offline-meta')); card.appendChild(details); }
            const actions = element('div', null, 'offline-actions');
            const read = button('Продолжить',()=>navigate(work.id)); read.classList.add('offline-continue'); read.setAttribute('aria-label','Продолжить чтение'); read.disabled=work.resumeAvailable!==true;
            if (read.disabled && work.hasResume) {
                read.title=work.resumeMissing ? 'Сохранённая глава отсутствует в работе' : 'Глава продолжения ещё не скачана';
                if (!work.error && work.status!=='downloading') { progress.textContent=read.title; progress.hidden=false; }
            }
            actions.appendChild(read);
            const tools=element('div',null,'offline-tools'); actions.appendChild(tools);
            const download=actionButton(work.status === 'complete' ? 'Обновить' : 'Продолжить загрузку',work.status === 'complete' ? 'refresh' : 'download',()=>startDownload(work));
            download.dataset.downloadAction=''; download.dataset.idleLabel=download.title; download.dataset.idleIcon=work.status==='complete' ? 'refresh' : 'download'; tools.appendChild(download);
            if (work.status === 'downloading' && globalThis.FicbookDownloads.currentDownload()?.work!==work.id) tools.appendChild(actionButton('Приостановить','pause', async () => { await rpc('cancel', { work:work.id }); await library(offset); }));
            const remove=actionButton('Удалить','delete', async () => { if (confirm(work.pending ? 'Убрать незавершённую загрузку?' : 'Удалить скачанную работу? Прогресс чтения сохранится.')) { await rpc('delete', { work:work.id }); downloadStates.delete(work.id); await library(offset); } });
            remove.dataset.deleteAction=''; tools.appendChild(remove); card.appendChild(actions);
            results.appendChild(card);
        }
        if (offset > 0) results.appendChild(button('Предыдущие работы', () => library(Math.max(0,offset-40))));
        if (offset + pageCount < result.total) results.appendChild(button('Следующие работы', () => library(offset+40)));
        if (mounted) mounted.querySelector('.offline-library-results').replaceWith(results);
        else { main.appendChild(results); document.body.replaceChildren(main); }
        const search=main.querySelector('.offline-search');
        if (result.libraryTotal===0 && search.contains(document.activeElement)) document.activeElement.blur();
        search.hidden=result.libraryTotal===0;
        search.querySelector('[data-clear-search]').hidden=!libraryQuery;
        updateLibraryUrl();
        paintDownloads();
        paintSiteButton();
        paintLibraryMessage();
        void presentationReady();
        try { const state = await rpc('network-state'); if (request === libraryRequest) updateNetwork(state.online); } catch (_) { if (request === libraryRequest) updateNetwork(false); }
    }
    const loadScript = path => new Promise((resolve,reject) => {
        const script=document.createElement('script'); script.src=path;
        const fail=()=>{clearTimeout(timer);script.remove();reject(new Error('Не удалось открыть читалку'));};
        const timer=setTimeout(fail,10000);
        script.onload=()=>{clearTimeout(timer);resolve();}; script.onerror=fail;
        document.head.appendChild(script);
    });
    function prepareReader() {
        if (!readerAssets) readerAssets=loadScript('ficbook_progress.js').then(()=>loadScript('ficbook_reader.js')).then(()=>{
            if (!mountReader) throw new Error('Не удалось подготовить читалку');
        });
        return readerAssets;
    }
    function mountSource(doc) {
        document.body.replaceChildren(...[...doc.body.childNodes].map(node=>document.importNode(node,true)));
        sourceReady=true;
        if (!mountReader()) throw new Error('Не удалось открыть сохранённую работу');
    }
    async function workCard(parsed) {
        const [work]=await Promise.all([rpc('work',{work:parsed.ficId}),prepareReader()]);
        // Older downloads have only a short title/description. A normal site
        // visit fills their card snapshot without downloading the chapters again.
        if (work.card?.version!==1) {
            try { const state=await rpc('network-state'); if (state.validated===true) { await rpc('online',{path:'/readfic/'+work.id}); return; } } catch (_) { /* Keep the cached work available. */ }
        }
        const snapshot=globalThis.FicbookDownloads.cardSnapshot(work.card || {}), description=element('p',work.description);
        const chapters=localChapters(work);
        const count=chapters.length, last=work.progress?.values?.['fic_last_active_'+work.id];
        offlineCardInfo={...snapshot,title:work.title,coverUrl:work.cover || null,author:snapshot.author || (work.author ? {name:work.author,href:null} : null),summaryHtml:snapshot.summaryHtml || (work.description ? description.outerHTML : null),chapters,firstChapterHref:chapters[0]?.saved ? chapters[0].href : null,chaptersCountLabel:count+' '+(count%100>=11 && count%100<=14 ? 'глав' : count%10===1 ? 'глава' : count%10>=2 && count%10<=4 ? 'главы' : 'глав'),resumePart:work.hasResume ? work.resumePart : '',hasResume:work.hasResume,resumeAvailable:work.resumeAvailable,resumeMissing:work.resumeMissing,resumePct:FicbookCore.clampPct(work.progress?.values?.['fic_pos_'+work.id+'_'+last] || 0)};
        FicbookCore.consumeNavigationIntent();
        importWorkProgress(work);
        const doc=globalThis.FicbookDownloads.chapterDocument(work,'root','',location.href);
        mountSource(doc);
    }
    function importWorkProgress(work) {
        const store=FicbookCore.storage('localStorage'), stale=[];
        for (let i=0;store && i<store.length;i++) { const key=store.key(i); if (/^fic_(?:pos_|anchor_|last_active_|furthest_read_|native_updated_)/.test(key)) stale.push(key); }
        stale.forEach(key=>FicbookCore.remove(store,key));
        globalThis.FicbookDownloads.importProgress(work.id,work.progress);
    }
    async function reader(parsed) {
        const [work] = await Promise.all([rpc('work', { work:parsed.ficId }),prepareReader()]);
        // Native storage is authoritative. This origin is an ephemeral reading cache,
        // so old works must not exhaust Gecko localStorage when opening a new one.
        importWorkProgress(work);
        if (!parsed.partId && work.resumeMissing) throw new Error('Сохранённая глава отсутствует в работе. Выберите главу в карточке');
        const part = parsed.partId || work.resumePart;
        if (!part) throw new Error('У этой работы ещё нет скачанных глав');
        const href = localUrl(work.id,part); history.replaceState(null,'',href);
        const result = await fetchHtml(href);
        if (!FicbookCore.peekNavigationIntent().read) FicbookCore.setNavigationIntent(href);
        mountSource(result.doc);
        const toast = element('p'); toast.setAttribute('role','status'); toast.style.cssText = 'position:fixed;top:48px;left:8px;right:8px;z-index:6000;background:#211c28;border-radius:12px;padding:8px;display:none'; document.body.appendChild(toast);
        window.addEventListener('ficbook-offline-error', event => { toast.textContent = event.detail; toast.style.display = 'block'; });
    }
    let started = false;
    window.addEventListener('ficbook-native-ready', () => {
        if (started && !route()) rpc('network-state').then(state => updateNetwork(state.online)).catch(() => {});
    });
    window.addEventListener('pageshow', event=>{if(event.persisted && started && !route())void presentationReady();});
    async function start() {
        if (started) return; started = true;
        try { await globalThis.FicbookDownloads.restoreSettings(); const parsed = route(); if (parsed?.card) await workCard(parsed); else if (parsed) await reader(parsed); else await library(); }
        catch (error) { showError(error.message); document.body.appendChild(button('Скачанное', () => { location.href = libraryUrl; })); }
    }
    if (FicbookCore.offlineAvailable()) void start(); else window.addEventListener('ficbook-native-ready', start, { once:true });
})();
