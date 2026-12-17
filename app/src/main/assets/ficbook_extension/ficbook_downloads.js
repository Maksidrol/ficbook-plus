(() => {
    'use strict';
    if (globalThis.FicbookDownloads) return;
    const workerMode = globalThis.FicbookDownloadWorker === true;
    let remoteDownload = null;
    let parser = null, active = null, restoringProgress = false, pendingWork = null, settingsTimer = null;
    const resets = new Map();
    const downloadButtons = new WeakMap();
    let resetScheduled = false;
    let cachedCardWork = null;
    let checkedPendingWork = null, pendingRequest = false;
    const rpc = (action, data) => FicbookCore.requestNative(action, data);
    const control = (op, data = {}) => rpc('download-control', { op,...data });
    function limitError(state) {
        const minutes = Math.max(1,Math.ceil(state.blockedMs / 60000));
        return Object.assign(new Error('Сервер ограничил запросы. Повторите загрузку не раньше чем через ' + minutes + ' мин.'), { serverLimited:true });
    }
    async function checkServerLimit() {
        const state = await control('state');
        if (state.blockedMs > 0) throw limitError(state);
    }
    async function recordServerLimit(error) {
        if (error.serverLimited || ![0,403,429].includes(error.status) && !(error.status >= 500 && error.status <= 599)) return;
        const state = await control('block', { status:error.status,retryAfter:error.retryAfter || '' });
        error.serverLimited = true; error.message = limitError(state).message;
    }
    function assertActive(batch) {
        if (batch.controller.signal.aborted || active !== batch || (!workerMode && document.visibilityState !== 'visible')) throw new Error('Загрузка приостановлена');
    }
    async function permit(kind) {
        const batch = active; assertActive(batch);
        const previous = batch.status;
        while (true) {
            const state = await control('permit', { work:batch.work,lease:batch.lease,kind });
            assertActive(batch);
            if (state.blockedMs > 0) throw limitError(state);
            if (!(state.waitMs > 0)) break;
            status('waiting',Math.ceil(state.waitMs / 1000));
            await new Promise((resolve,reject) => {
                const signal = batch.controller.signal;
                const abort = () => { clearTimeout(timer); signal.removeEventListener('abort',abort); reject(new Error('Загрузка приостановлена')); };
                const timer = setTimeout(() => { signal.removeEventListener('abort',abort); resolve(); },Math.min(state.waitMs,5000));
                signal.addEventListener('abort',abort,{once:true}); if (signal.aborted) abort();
            });
        }
        if (previous) status(previous.state,previous.saved,previous.total);
    }
    async function checkChallenge(doc) {
        // An embedded Turnstile widget on an actual work is not a full-page challenge.
        if (doc.querySelector('div#content.js-part-text')?.textContent.trim() || doc.querySelector('.fanfic-hat,.list-of-fanfic-parts li.part')) return;
        const heading = (doc.title || '') + ' ' + (doc.querySelector('h1')?.textContent || '');
        if (/just a moment|attention required|checking your browser|проверка доступа|проверка безопасности|verify you are human/i.test(heading) || doc.querySelector('#challenge-running,#challenge-form,.cf-challenge')) {
            const error = Object.assign(new Error('Сайт требует проверку доступа'), { status:0 });
            await recordServerLimit(error); throw error;
        }
    }
    async function fetchPage(href) {
        // The persistent extension has host permission and uses the same abortable
        // HTML transport as site pages. Only the legacy local-page path needs JNI.
        const local = !workerMode && !!globalThis.FicbookOffline;
        await permit(local ? 'image' : 'page');
        try {
            // Unexpected redirects stop an archive instead of silently issuing extra HTTP requests.
            const response = local ? await rpc('download-page',{url:href,work:active.work,lease:active.lease}) : null;
            assertActive(active);
            if (response?.limited) throw limitError(response);
            const page = local ? {html:response.html,url:href,doc:FicbookCore.parseHtml(response.html,href)} :
                await FicbookCore.fetchHtml(href,{signal:active.controller.signal,allowCache:false,allowRedirects:false});
            await checkChallenge(page.doc); return page;
        } finally { await control('finished',{lease:active.lease}); }
    }
    const online = (work, part = 'root') => 'https://ficbook.net/readfic/' + work + (part === 'root' ? '' : '/' + part);
    const escape = text => String(text).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
    function chapterDocument(work, part, html, href = online(work.id, part)) {
        const index = work.chapters.findIndex(item => item.id === part);
        const list = '<ul class="list-of-fanfic-parts">' + work.chapters.map(item => '<li class="part"><a class="part-link" href="' + escape(online(work.id, item.id)) + '"><div class="part-title"><h3>' + escape(item.title) + '</h3></div></a></li>').join('') + '</ul>';
        const prev = work.chapters[index - 1], next = work.chapters[index + 1];
        const nav = '<div class="navigation-to-fanfic-parts-container">' + (prev ? '<a class="btn-prev" href="' + online(work.id, prev.id) + '">Назад</a>' : '') + (next ? '<a class="btn-next" href="' + online(work.id, next.id) + '">Вперёд</a>' : '') + '</div>';
        return FicbookCore.parseHtml('<section class="chapter-info"><h1 class="heading">' + escape(work.title) + '</h1></section>' + list + nav + html, href);
    }
    async function cachedChapter(href) {
        const route = FicbookCore.readRoute(href);
        if (!route) throw new Error('Неверная глава');
        const result = await rpc('chapter', { work:route.ficId, part:route.partId || 'root' });
        const doc = chapterDocument(result, result.part, result.html, href);
        return { doc, html:doc.documentElement.outerHTML, url:href };
    }
    async function imageData(href, signal) {
        if (!href) return '';
        const batch = active; assertActive(batch);
        if (batch.images.has(href)) return batch.images.get(href);
        if (batch.failedImages.has(href)) return '';
        const source=new URL(href);if(source.protocol!=='https:')return '';const host=source.hostname;
        if ((batch.imageBlocks.get(host) || 0)>Date.now()) return '';
        await permit('image');
        try {
            assertActive(batch);
            const request = rpc('image',{url:href,lease:batch.lease,work:batch.work});
            const result = await new Promise((resolve,reject) => {
                const abort = () => { signal?.removeEventListener('abort',abort); reject(new Error('Загрузка приостановлена')); };
                signal?.addEventListener('abort',abort,{once:true}); if (signal?.aborted) abort();
                request.then(value => { signal?.removeEventListener('abort',abort); resolve(value); },error => { signal?.removeEventListener('abort',abort); reject(error); });
            });
            if (result.limited) throw limitError(result);
            assertActive(batch);
            if (result.host && result.hostBlockedMs>0) batch.imageBlocks.set(result.host,Date.now()+result.hostBlockedMs);
            const data = result.data || '';
            if (!data && batch.failedImages.size<256) batch.failedImages.add(href);
            if (batch.images.size < 24 && batch.imageBytes + data.length <= 12 * 1024 * 1024) { batch.images.set(href,data); batch.imageBytes += data.length; }
            return data;
        } catch (error) {
            if (error.serverLimited || signal?.aborted) throw error;
            if (batch.failedImages.size<256) batch.failedImages.add(href);
            // Optional image failure never triggers another network request.
            return '';
        }
        // Native owns the image flight, including redirects and cancellation.
    }
    async function packChapter(doc, signal) {
        const content = doc.querySelector('div#content.js-part-text');
        if (!content?.textContent.trim()) throw new Error('Сайт не вернул текст главы. Возможно, требуется вход или проверка');
        // Keep remote image attributes in a document without a browsing context.
        // Adopting a clone into the live document can start unpaced image loads even off-screen.
        const staging = document.implementation.createHTMLDocument('');
        const body = staging.createElement('div');
        const title = staging.createElement('div'); title.className = 'title-area';
        const heading = staging.createElement('h2'); heading.textContent = doc.querySelector('.title-area h2')?.textContent || 'Текст работы'; title.appendChild(heading); body.appendChild(title);
        const clone = staging.importNode(content,true);
        clone.querySelectorAll('script, style, iframe, .fanfic-text-promo, .js-text-insert, .fb-ad-slot, app-install-ads').forEach(n => n.remove());
        body.appendChild(clone);
        const notes=[...doc.querySelectorAll('.part-footnotes, .part_footnotes, .footnote-item, [data-footnote-id]')].filter(node=>!content.contains(node));
        const noteSet=new Set(notes);
        notes.filter(node=>{for(let parent=node.parentElement;parent;parent=parent.parentElement)if(noteSet.has(parent))return false;return true;}).forEach(node=>body.appendChild(staging.importNode(node,true)));
        for (const [id, html] of Object.entries(FicbookCore.footnoteData(doc))) {
            if ([...body.querySelectorAll('.footnote-item')].some(node=>node.id===id || node.getAttribute('data-footnote-id')===id)) continue;
            const note = staging.createElement('div'); note.className = 'footnote-item'; note.id = id; note.innerHTML = FicbookCore.sanitizeHtml(html); body.appendChild(note);
        }
        for (const img of body.querySelectorAll('img')) {
            const data = await imageData(FicbookCore.imageUrl(img, FicbookCore.documentUrl(doc)), signal);
            if (data) {
                for (const name of ['srcset','sizes','data-src','data-srcset','data-original','data-lazy-src']) img.removeAttribute(name);
                img.src=data; img.setAttribute('loading','lazy'); img.setAttribute('decoding','async');
            }
            else { const label = document.createElement('span'); label.textContent = '[Изображение' + (img.alt ? ': ' + img.alt : ' недоступно') + ']'; img.replaceWith(label); }
        }
        body.querySelectorAll('a[href]').forEach(a => { const raw = a.getAttribute('href'); if (raw && !raw.startsWith('#')) { const href = FicbookCore.httpUrl(raw, FicbookCore.documentUrl(doc)); if (href) a.href = href; } });
        const html = DOMPurify.sanitize(body.innerHTML, { FORBID_TAGS:['script','style','iframe','form','input','button','object','embed','svg','math'], FORBID_ATTR:['style','srcset'], ADD_ATTR:['data-footnote-id'] });
        if (new TextEncoder().encode(html).length > 8 * 1024 * 1024) throw new Error('Глава слишком большая для сохранения');
        return html;
    }
    function shortDownloadError(message) {
        if (/открыть загрузчик/i.test(message)) return 'Ошибка запуска загрузчика';
        if (/мест|storage|space|disk.*full|sqlite.*full/i.test(message)) return 'Нет места';
        if (/ограничил|too many|429|403/i.test(message)) return 'Ограничение сервера';
        if (/проверку доступа|проверка доступа/i.test(message)) return 'Проверка доступа';
        if (/network|failed to fetch|подключ|нет сети/i.test(message)) return 'Нет сети';
        if (/связь|не ответил/i.test(message)) return 'Ошибка связи';
        if (/фоновую загрузку|загрузку в фоне|фоновая загрузка/i.test(message)) return 'Не удалось запустить фон';
        if (/подготовить загрузку/i.test(message)) return 'Загрузчик не готов';
        if (/перенаправ|другую (?:работу|главу)/i.test(message)) return 'Откройте работу на сайте';
        if (/оглавление|определить.*глав/i.test(message)) return 'Не удалось получить главы';
        if (/слишком больш/i.test(message)) return 'Слишком большой размер';
        if (/Загрузка остановлена|Загрузка прервана/i.test(message)) return 'Загрузка прервана';
        const http = /HTTP\s+(\d{3})/i.exec(message || '');
        if (http) return 'Ошибка сайта: ' + http[1];
        return 'Ошибка загрузки';
    }
    function cardSnapshot(info) {
        const clean=(value,key='',depth=0)=>{
            if (depth>6 || value==null) return null;
            if (typeof value==='string') {
                if (/avatar|image|cover/i.test(key)) return null;
                if (/href|url/i.test(key)) return FicbookCore.httpUrl(value);
                if (/html/i.test(key)) {
                    const body=document.implementation.createHTMLDocument('').createElement('div'); body.innerHTML=FicbookCore.sanitizeHtml(value);
                    body.querySelectorAll('img,picture,video,audio,source').forEach(node=>node.remove());
                    body.querySelectorAll('a[href]').forEach(node=>{ const raw=node.getAttribute('href'); if (raw.startsWith('#')) return; const href=FicbookCore.httpUrl(raw); if (href) node.href=href; else node.removeAttribute('href'); });
                    return body.innerHTML.slice(0,24000);
                }
                return value.slice(0,8000);
            }
            if (typeof value==='number') return Number.isFinite(value) ? value : null;
            if (typeof value==='boolean') return value;
            if (Array.isArray(value)) return value.slice(0,128).map(item=>clean(item,key,depth+1)).filter(item=>item!==null);
            if (typeof value==='object' && !value.nodeType) return Object.fromEntries(Object.entries(value).slice(0,32).filter(([name])=>!['__proto__','prototype','constructor'].includes(name)).map(([name,item])=>[name,clean(item,name,depth+1)]));
            return null;
        };
        const fields=['title','author','rating','status','direction','directionBadges','metaRows','fandoms','pairings','characters','tags','summaryHtml','stats','notes','notesHtml','dedication','permissions','promoHtml','creators','specialBadges','collections'];
        const result=Object.fromEntries(fields.filter(key=>info?.[key]!=null).map(key=>[key,clean(info[key],key)]));
        if (result.title) result.version=1;
        if (new TextEncoder().encode(JSON.stringify(result)).length>256*1024) for (const key of fields) if (Array.isArray(result[key])) result[key]=result[key].slice(0,16);
        return new TextEncoder().encode(JSON.stringify(result)).length<=256*1024 ? result : {};
    }
    async function cacheViewedCard() {
        const route=FicbookCore.readRoute();
        if (active || !parser || globalThis.FicbookOffline || !FicbookCore.offlineAvailable() || !route || route.partId ||
            document.readyState==='loading' || !document.querySelector('.fanfic-hat') || cachedCardWork===route.ficId) return;
        cachedCardWork=route.ficId;
        try {
            await rpc('work',{work:route.ficId});
            if (active || FicbookCore.readRoute()?.ficId!==route.ficId) return;
            const info=parser(document), card=cardSnapshot(info);
            if (!card.version) return;
            const body=document.implementation.createHTMLDocument('').createElement('div'); body.innerHTML=FicbookCore.sanitizeHtml(info.summaryHtml);
            await rpc('card',{work:route.ficId,card,title:info.title,author:info.author?.name || '',description:body.textContent});
        } catch (_) { /* Viewing an online work must never depend on its offline copy. */ }
    }
    function paintDownloadProgress(button, state, saved = 0, total = 0, error = '') {
        const container=button.parentElement; if (!container) return;
        let progress=container.querySelector('.m3-offline-progress');
        if (!progress) {
            progress=document.createElement('span'); progress.className='m3-offline-progress'; progress.setAttribute('aria-hidden','true');
            progress.style.cssText='font-size:calc(12px * var(--m3-font-scale,1));line-height:1.3;font-weight:500;color:var(--md-on-surface-variant,#cac4d0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:calc(100vw - 180px);min-width:0;pointer-events:none';
        }
        if (progress.nextElementSibling!==button) container.insertBefore(progress,button);
        const busy=state==='preparing'||state==='loading'||state==='waiting';
        const last=active?.work===FicbookCore.readRoute()?.ficId ? active.progress : null;
        const count=state==='loading' || total>0 ? {saved,total} : last;
        const text=progressText(count?.saved,count?.total,error);
        if (progress.textContent!==text) progress.textContent=text;
        progress.hidden=!busy && !error; progress.style.display=busy || error ? '' : 'none';
        progress.style.color=error ? 'var(--md-error,#ffb4ab)' : 'var(--md-on-surface-variant,#cac4d0)';
        progress.title=error || text;
    }
    function paintDownloadButton(button, state, saved = 0, total = 0, error = '') {
        if (/приостановлена|ручная пауза/i.test(error)) error='';
        const busy = state === 'preparing' || state === 'loading' || state === 'waiting';
        const count = state==='loading' || total>0 ? {saved,total} : active?.progress;
        const label = busy ? count?.saved > 0 ? 'Загрузка · '+count.saved+' из '+count.total : 'Скачивание' :
            ({ ready:'Скачать', paused:'Продолжить загрузку', complete:'Скачано' })[state];
        let icon = button.querySelector('svg');
        if (!icon) {
            icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
            icon.setAttribute('viewBox','0 0 24 24'); icon.setAttribute('aria-hidden','true'); icon.setAttribute('focusable','false');
            icon.style.cssText = 'width:20px;height:20px;flex-shrink:0;fill:currentColor';
            icon.appendChild(document.createElementNS(icon.namespaceURI,'path')); button.appendChild(icon);
        }
        const path = icon.querySelector('path');
        const readyPath = button.dataset.downloadPath || path.getAttribute('d') || 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z';
        button.dataset.downloadPath = readyPath;
        path.setAttribute('d', busy ? 'M6 19h4V5H6v14zm8-14v14h4V5h-4z' : state === 'complete' ? 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z' : readyPath);
        let caption = button.querySelector('.m3-offline-label');
        if (!caption) { caption = document.createElement('span'); caption.className = 'm3-offline-label'; caption.setAttribute('aria-live','polite'); caption.setAttribute('aria-atomic','true'); button.appendChild(caption); }
        caption.style.cssText = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0';
        caption.textContent = error ? shortDownloadError(error)+'. '+label : label; button.dataset.downloadState = state;
        button.setAttribute('aria-label', busy ? label + '. Приостановить загрузку' : label);
        button.title = busy ? label + '. Приостановить загрузку' : label;
        paintDownloadProgress(button,state,saved,total,error);
    }
    function status(state, saved = 0, total = 0, error = '') {
        if (active) { active.status = { state,saved,total }; if (state==='loading') active.progress={saved,total}; }
        document.querySelectorAll('.m3-offline-download').forEach(button => paintDownloadButton(button,state,saved,total,error));
        const count = state==='loading' || total>0 ? {saved,total} : active?.progress;
        const detail = {work:active?.work,update:active?.update === true,stored:active?.stored === true,title:active?.title || '',state,saved:count?.saved || 0,total:count?.total || 0,error,text:progressText(count?.saved,count?.total,error)};
        window.dispatchEvent(new CustomEvent('ficbook-download-status',{detail}));
        if (workerMode) FicbookCore.postWorkerMessage({type:'download-status',runId:globalThis.FicbookDownloadRunId,detail});
    }
    function progressText(saved = 0, total = 0, error = '') {
        return error ? shortDownloadError(error) : saved > 0 ? 'Глава '+saved+'/'+(total || '…') : 'Скачивание';
    }
    async function thumbnail(data, signal) {
        if (!data) return '';
        try {
            const image = new Image(); image.src = data;
            await new Promise((resolve,reject)=>{
                const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop);};
                const stop=()=>{cleanup();image.src='';reject(new Error('Загрузка приостановлена'));};
                const timer=setTimeout(()=>{cleanup();image.src='';reject(new Error('Обложка не ответила'));},5000);
                signal?.addEventListener('abort',stop,{once:true});
                image.decode().then(value=>{cleanup();resolve(value);},error=>{cleanup();reject(error);});
                if (signal?.aborted) stop();
            });
            const canvas = document.createElement('canvas'); canvas.width = 180; canvas.height = Math.max(1,Math.round(image.height * 180 / image.width));
            canvas.height = Math.min(canvas.height,360); canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
            const result = canvas.toDataURL('image/jpeg',0.8); return result.length <= 128 * 1024 ? result : '';
        } catch (error) { if(signal?.aborted) throw error; return data.length <= 128 * 1024 ? data : ''; }
    }
    function archiveChapters(info, doc, work) {
        const chapters=info.chapters.map(item=>({id:item.partId,title:item.title,revision:item.revision || ''}));
        const nodes=[...doc.querySelectorAll('.list-of-fanfic-parts li.part')];
        if (!chapters.length) {
            if (nodes.length || !doc.querySelector('div#content.js-part-text')?.textContent.trim()) throw new Error('Не удалось определить оглавление работы');
            chapters.push({id:'root',title:doc.querySelector('.title-area h2')?.textContent.trim() || 'Текст работы',revision:''});
        }
        const ids=new Set(chapters.map(chapter=>chapter.id));
        if (nodes.some(node=>![...node.querySelectorAll('a[href]')].some(link=>{
            const route=FicbookCore.readRoute(FicbookCore.httpUrl(link.getAttribute('href'),FicbookCore.documentUrl(doc)));
            return route?.ficId===work && ids.has(route.partId);
        }))) throw new Error('Оглавление работы неполное');
        const size=(info.metaRows || []).filter(row=>/^Размер\s*:/i.test(row)).join(' ');
        const count=/([0-9][0-9 \u00a0\u202f]*)\s+(?:часть|части|частей|глава|главы|глав)(?=$|[\s,.;])/i.exec(size);
        if (count && Number(count[1].replace(/\s/g,''))!==chapters.length) throw new Error('Оглавление работы неполное');
        return chapters;
    }
    function downloadToken() {
        if (crypto.randomUUID) return crypto.randomUUID();
        const bytes=crypto.getRandomValues(new Uint8Array(16)); bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128;
        const hex=[...bytes].map(value=>value.toString(16).padStart(2,'0')).join('');
        return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    }
    async function download(work, update = false, known = null) {
        if (!workerMode && FicbookCore.backgroundDownloadsAvailable()) {
            try {
                const title = known?.title || document.querySelector('#m3-book-card-root .m3-card-title,h1.heading')?.textContent || '';
                receiveRemoteDownload(await rpc('background-download',{op:'start',work,update,title}));
            } catch (error) { remoteFailure(work,error); }
            return;
        }
        if (active || !parser || (!workerMode && document.visibilityState !== 'visible')) return;
        const controller = new AbortController(); const batch = active = { work, update, controller, token:null,lease:null,images:new Map(),imageBytes:0,failedImages:new Set(),imageBlocks:new Map() };
        if (known?.chapters?.length) batch.progress={saved:update && !known.staged ? 0 : known.saved || 0,total:known.chapters.length};
        let completed = false, failure = null;
        try {
            status('preparing');
            const acquired = await control('acquire',{work});
            if (acquired.blockedMs > 0) throw limitError(acquired);
            if (!acquired.lease) throw new Error('Другая загрузка ещё выполняется. Повторите позже');
            batch.lease = acquired.lease; assertActive(batch);
            // A fresh complete HTML response is independent of Vue's current partial DOM.
            const root = await fetchPage(online(work));
            await checkChallenge(root.doc);
            if (FicbookCore.readRoute(root.url)?.ficId !== work) throw new Error('Сайт перенаправил на другую работу');
            const info = parser(root.doc);
            batch.title = info.title || 'Работа ' + work;
            const chapters = archiveChapters(info,root.doc,work);
            status('loading',0,chapters.length);
            const cover = await thumbnail(await imageData(info.coverUrl, controller.signal),controller.signal);
            const description = document.implementation.createHTMLDocument('').createElement('div'); description.innerHTML = FicbookCore.sanitizeHtml(info.summaryHtml);
            assertActive(batch);
            batch.token=downloadToken();
            const manifest = await rpc('begin', { work, token:batch.token, title:info.title || 'Работа ' + work, cover, chapters, update, author:info.author?.name || '',description:description.textContent,card:cardSnapshot(info) });
            batch.token=manifest.token; batch.stored=true; assertActive(batch);
            importProgress(work,manifest.progress);
            let saved = manifest.chapters.filter(chapter => chapter.saved).length;
            status('loading',saved,manifest.chapters.length);
            for (const chapter of manifest.chapters) {
                if (controller.signal.aborted) throw new Error('Загрузка приостановлена');
                if (chapter.saved && chapter.id !== 'root') continue;
                const page = chapter.id === 'root' ? root : await fetchPage(online(work, chapter.id));
                const route = FicbookCore.readRoute(page.url);
                if (!route || route.ficId !== work || (route.partId || 'root') !== chapter.id) throw new Error('Сайт вернул другую главу');
                const html = await packChapter(page.doc, controller.signal);
                if (controller.signal.aborted) throw new Error('Загрузка приостановлена');
                await rpc('put', { work, token:manifest.token, part:chapter.id, html });
                if (!chapter.saved) saved++;
                status('loading',saved,manifest.chapters.length);
            }
            assertActive(batch); await rpc('finish', { work, token:manifest.token });
            completed = true;
            await syncProgress(work);
            if (!workerMode) await syncSettings();
            status('complete');
        } catch (error) {
            const message = controller.signal.aborted ? 'Загрузка приостановлена' : error.message;
            if (batch.token) {
                try {
                    const state=await rpc('download-state',{work,token:batch.token});
                    if (state.owned && state.status==='complete') { completed=true; status('complete'); return; }
                    if (state.owned && state.status==='downloading') await rpc('pause',{work,token:batch.token,error:message});
                } catch (_) { try { await rpc('pause',{work,token:batch.token,error:message}); } catch (_) {} }
            }
            // Before begin returns a token, this attempt owns no native download.
            // A failed fetch must not cancel another attempt or alter a complete copy.
            failure = message;
            pendingWork = null;
        } finally {
            if (batch.lease) { try { await control('release',{lease:batch.lease,completed}); } catch (_) {} }
            if (failure) {
                status('paused',0,0,controller.signal.aborted ? '' : failure);
                const button = document.querySelector('.m3-offline-download'); if (button) button.title = failure;
                if (!controller.signal.aborted && !button) window.dispatchEvent(new CustomEvent('ficbook-download-error',{detail:failure}));
            }
            active = null;
        }
    }
    async function syncProgress(work = FicbookCore.readRoute()?.ficId, partOverride = null) {
        // Opening a local work card must not overwrite native reading progress
        // with empty values from a document that has never mounted the reader.
        if (!document.getElementById('clean-reader-container')) return;
        if (!work || !FicbookCore.offlineAvailable() || (restoringProgress && !partOverride)) return;
        const store = FicbookCore.storage('localStorage'); if (!store) return;
        const values = {};
        const part = partOverride || store.getItem('fic_last_active_' + work) || FicbookCore.readRoute()?.partId || 'root';
        for (const key of ['fic_last_active_' + work,'fic_furthest_read_' + work,'fic_pos_' + work + '_' + part,'fic_anchor_' + work + '_' + part]) values[key] = store.getItem(key);
        const previous = Number(store.getItem('fic_native_updated_' + work)) || 0;
        const updated = Math.max(Date.now(),Number.isFinite(previous) ? Math.min(previous+1,Date.now()+30000) : 0); store.setItem('fic_native_updated_' + work, String(updated));
        try { await rpc('progress', { work, values, updated }); } catch (_) {}
    }
    async function syncSettings() {
        if (!FicbookCore.offlineAvailable()) return;
        clearTimeout(settingsTimer); settingsTimer = null;
        const store = FicbookCore.storage('localStorage'); const value = store?.getItem('ficbook_m3_settings'); if (!value) return;
        const previous = Number(store.getItem('fic_native_settings_updated')) || 0;
        const updated = Math.max(Date.now(),Number.isFinite(previous) ? Math.min(previous+1,Date.now()+30000) : 0);
        store.setItem('fic_native_settings_updated',String(updated));
        try { await rpc('settings', { value,updated }); } catch (_) {}
    }
    function scheduleSettings() { if (!FicbookCore.offlineAvailable()) return; clearTimeout(settingsTimer); settingsTimer = setTimeout(() => { void syncSettings(); },100); }
    async function restoreSettings() {
        if (!FicbookCore.offlineAvailable()) return;
        try {
            const record = await rpc('settings'); const store = FicbookCore.storage('localStorage');
            if (store && record.value && record.updated > (Number(store.getItem('fic_native_settings_updated')) || 0)) {
                store.setItem('ficbook_m3_settings',record.value); store.setItem('fic_native_settings_updated',String(record.updated)); window.dispatchEvent(new Event('ficbook-native-settings'));
            }
        } catch (_) {}
    }
    function importProgress(work, record) {
        const store = FicbookCore.storage('localStorage'); if (!store || !record) return;
        const local = Number(store.getItem('fic_native_updated_' + work)) || 0;
        if (record.updated <= local) return false;
        for (const [key, value] of Object.entries(record.values || {})) { if (key === 'ficbook_m3_settings') continue; if (value === null) { store.removeItem(key); if (key.startsWith('fic_pos_')) store.removeItem(key.replace('fic_pos_','fic_anchor_')); } else store.setItem(key, value); }
        store.setItem('fic_native_updated_' + work, String(record.updated));
        return true;
    }
    function resetProgress(work, part) {
        if (!FicbookCore.offlineAvailable()) return;
        if (!resets.has(work)) resets.set(work,new Set()); resets.get(work).add(part);
        if (resetScheduled) return; resetScheduled = true;
        queueMicrotask(async () => {
            resetScheduled = false;
            const batch = Array.from(resets); resets.clear();
            for (const [work,parts] of batch) {
                const store = FicbookCore.storage('localStorage'); const previous = Number(store?.getItem('fic_native_updated_' + work)) || 0;
                const updated = Math.max(Date.now(),Number.isFinite(previous) ? Math.min(previous+1,Date.now()+30000) : 0);
                store?.setItem('fic_native_updated_' + work,String(updated));
                try { await rpc('reset-progress', { work,parts:Array.from(parts),updated }); } catch (_) {}
            }
        });
    }
    async function restoreLibraryProgress() {
        if (globalThis.FicbookOffline || !FicbookCore.ficbookUrl(location.href) || !FicbookCore.offlineAvailable()) return;
        try {
            const list = await rpc('list');
            for (const summary of list.works.slice().sort((a,b) => a.progress.updated-b.progress.updated)) {
                const local = Number(FicbookCore.storage('localStorage')?.getItem('fic_native_updated_' + summary.id)) || 0;
                if (summary.progress.updated <= local) continue;
                const work = await rpc('work', { work:summary.id });
                if (!importProgress(work.id,work.progress)) continue;
                FicbookCore.rememberWork({ ficId:work.id,title:work.title });
                FicbookCore.rememberReadingIndex({ficId:work.id,chapters:work.chapters,partId:work.progress.values['fic_last_active_' + work.id],status:work.card?.status || undefined,complete:true,checkedAt:work.modified});
                const part = work.progress.values['fic_last_active_' + work.id];
                if (part) FicbookCore.recordReading({ ficId:work.id,partId:part,partTitle:work.chapters.find(item => item.id === part)?.title,updatedAt:work.progress.updated,restored:true });
            }
            window.dispatchEvent(new Event('ficbook-offline-progress'));
        } catch (_) {}
    }
    async function restoreNativeProgress() {
        const route = FicbookCore.readRoute();
        if (!route) { await restoreLibraryProgress(); return; }
        if (globalThis.FicbookOffline || !FicbookCore.offlineAvailable()) return;
        restoringProgress = true;
        try {
            const work = await rpc('work', { work:route.ficId });
            if (importProgress(route.ficId, work.progress)) window.dispatchEvent(new CustomEvent('ficbook-native-progress', { detail:route.ficId }));
        } catch (_) {} finally { restoringProgress = false; runPending(); }
    }
    function attach() {
        if (!FicbookCore.offlineAvailable() || globalThis.FicbookOffline) return;
        const header = document.getElementById('m3-search-row');
        if (header) {
            let shortcut = header.querySelector('#m3-downloads-button');
            if (!shortcut) {
                shortcut = document.createElement('button'); shortcut.id = 'm3-downloads-button'; shortcut.type = 'button';
                shortcut.className = 'btn-top-bar'; shortcut.setAttribute('aria-label','Скачанное'); shortcut.title = 'Скачанное';
                shortcut.style.cssText = 'width:44px;height:44px;flex-shrink:0;display:flex;align-items:center;justify-content:center';
                shortcut.innerHTML = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v3h14v-3H5z"/></svg>';
                shortcut.addEventListener('click', () => { void rpc('open').catch(() => {}); });
                header.appendChild(shortcut);
            } else if (header.lastElementChild !== shortcut) header.appendChild(shortcut);
        }
        const route = FicbookCore.readRoute();
        const container = document.querySelector('#m3-book-card-root .m3-card-top-bar-actions');
        if (route && container) {
            let button = container.querySelector('.m3-offline-download');
            if (!button) { button = document.createElement('button'); button.type = 'button'; button.className = 'm3-card-top-bar-btn m3-offline-download'; container.insertBefore(button,container.querySelector('[aria-label="Поделиться ссылкой"]')); }
            button.disabled = false;
            button.style.cssText = 'position:relative;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;flex-shrink:0';
            const binding = downloadButtons.get(button);
            if (FicbookCore.backgroundDownloadsAvailable() && remoteDownload) receiveRemoteDownload(remoteDownload);
            if (binding?.work === route.ficId) {
                if (active?.work===route.ficId && active.status) paintDownloadProgress(button,active.status.state,active.status.saved,active.status.total);
                FicbookCore.publishPageState(); return;
            }
            if (binding) button.removeEventListener('click',binding.handler);
            const running = currentDownload();
            const current = running?.work === route.ficId ? running : remoteDownload?.work === route.ficId ? remoteDownload : null;
            paintDownloadButton(button,current?.state || 'ready',current?.saved || 0,current?.total || 0,current?.error || '');
            downloadAvailability(button);
            const handler = async () => {
                const running = currentDownload();
                if (FicbookCore.backgroundDownloadsAvailable() && button.dataset.downloadState==='complete') { await rpc('open',{work:route.ficId}).catch(error => remoteFailure(route.ficId,error)); return; }
                if (running) { if (running.work === route.ficId) await pauseDownload(route.ficId).catch(error => remoteFailure(route.ficId,error)); return; }
                if (FicbookCore.backgroundDownloadsAvailable()) {
                    if (button.dataset.downloadState==='complete') await rpc('open',{work:route.ficId}).catch(error => remoteFailure(route.ficId,error));
                    else await download(route.ficId,button.dataset.downloadUpdate==='true' || (remoteDownload?.work===route.ficId && remoteDownload.update===true));
                    return;
                }
                let update = false, known = null;
                try { const info = await rpc('work', { work:route.ficId }); if (info.status === 'complete') { await rpc('open', { work:route.ficId }); return; } update = info.update === true; known=update ? await rpc('download-state',{work:route.ficId,token:''}) : info; } catch (_) {}
                void download(route.ficId,update,known);
            };
            downloadButtons.set(button,{work:route.ficId,handler}); button.addEventListener('click',handler);
            rpc('work', { work:route.ficId }).then(work => { button.dataset.downloadUpdate=String(work.update===true); const running=currentDownload(); if (button.isConnected && downloadButtons.get(button)?.work === route.ficId && (!running || running.work!==route.ficId) && button.dataset.downloadState === 'ready') { paintDownloadButton(button,work.status === 'complete' ? 'complete' : 'paused',0,0,work.status === 'complete' ? '' : work.error || ''); downloadAvailability(button); } }).catch(() => {});
        }
        FicbookCore.publishPageState();
    }
    function runPending() { if (pendingWork && parser && !active && document.visibilityState === 'visible') { const pending = pendingWork; pendingWork = null; void download(pending.work,pending.update); } }
    async function takePending() {
        const route=FicbookCore.readRoute();
        if (globalThis.FicbookOffline || !FicbookCore.offlineAvailable() || !parser || !route || route.partId || pendingRequest || checkedPendingWork===route.ficId ||
            document.readyState==='loading' || !document.querySelector('.fanfic-hat,.list-of-fanfic-parts li.part,div#content.js-part-text')) return;
        pendingRequest=true;
        try { const pending=await rpc('pending-download',{work:route.ficId});
            if (FicbookCore.readRoute()?.ficId!==route.ficId) return;
            checkedPendingWork=route.ficId;
            if (pending.work===route.ficId) { pendingWork={work:route.ficId,update:pending.update===true}; runPending(); }
        } catch (_) { /* A disconnected document must not consume the next document's task. */ }
        finally { pendingRequest=false; }
    }
    function currentDownload() { return active ? {work:active.work,...active.status} : remoteDownload?.busy ? {...remoteDownload} : null; }
    function downloadAvailability(button) {
        const running=currentDownload(), work=FicbookCore.readRoute()?.ficId;
        button.disabled=!!running && (running.work===work ? running.stopping===true : button.dataset.downloadState!=='complete');
        button.title=button.disabled ? (running.work===work ? 'Приостановка…' : 'Другая работа уже скачивается') : button.getAttribute('aria-label') || button.title;
    }
    function pauseDownload(work) {
        if (active?.work === work) { active.controller.abort(); return Promise.resolve(); }
        if (FicbookCore.backgroundDownloadsAvailable()) return rpc('background-download',{op:'pause',work,runId:remoteDownload?.runId}).then(receiveRemoteDownload).catch(error => remoteFailure(work,error));
        return Promise.resolve();
    }
    function remoteFailure(work,error) {
        const running = currentDownload(), own = running?.work === work ? running : null;
        const detail = {work,state:own?.state || 'paused',saved:own?.saved || 0,total:own?.total || 0,busy:!!own,error:error.message,text:shortDownloadError(error.message)};
        document.querySelectorAll('.m3-offline-download').forEach(button => { if (FicbookCore.readRoute()?.ficId === work) paintDownloadButton(button,detail.state,detail.saved,detail.total,detail.error); });
        window.dispatchEvent(new CustomEvent('ficbook-download-status',{detail}));
    }
    function receiveRemoteDownload(state) {
        if (!state || !Number.isSafeInteger(state.revision) || state.revision < (remoteDownload?.revision ?? -1)) return;
        const duplicate = remoteDownload?.revision === state.revision;
        remoteDownload = {...state};
        document.querySelectorAll('.m3-offline-download').forEach(button => {
            const work = FicbookCore.readRoute()?.ficId;
            if (state.work === work) paintDownloadButton(button,state.state || 'paused',state.saved,state.total,state.error || '');
            downloadAvailability(button);
        });
        if (!duplicate && state.work) window.dispatchEvent(new CustomEvent('ficbook-download-status',{detail:{...state,text:state.stopping ? 'Приостановка…' : progressText(state.saved,state.total,state.error)}}));
    }
    window.addEventListener('ficbook-background-download-state',event => receiveRemoteDownload(event.detail));
    globalThis.FicbookDownloads = Object.freeze({ progressText, cardSnapshot, setParser: fn => { parser = fn; if (!workerMode) { attach(); runPending(); void cacheViewedCard(); } }, parserReady: () => !!parser, checkServerLimit, recordServerLimit, chapterDocument, cachedChapter, syncProgress, resetProgress, syncSettings, scheduleSettings, restoreSettings, importProgress, download, currentDownload, pauseDownload, restoringProgress: () => restoringProgress });
    if (workerMode) return;
    async function nativeReady() {
        if (FicbookCore.backgroundDownloadsAvailable()) receiveRemoteDownload(FicbookCore.backgroundDownloadState());
        if (!FicbookCore.offlineAvailable()) return;
        attach();
        await restoreSettings();
        const route = FicbookCore.readRoute();
        if (!route) await restoreLibraryProgress();
        if (route && !globalThis.FicbookOffline) {
            await restoreNativeProgress();
            await takePending();
        }
        void cacheViewedCard();
    }
    window.addEventListener('ficbook-native-ready', nativeReady);
    document.addEventListener('DOMContentLoaded', () => { attach(); void nativeReady(); });
    window.addEventListener('pageshow', attach);
    let errorPanel = null;
    function installErrorStyles() {
        if (document.getElementById('ficbook-error-styles')) return;
        const style=document.createElement('style'); style.id='ficbook-error-styles';
        style.textContent='.ficbook-error-panel{position:fixed!important;left:16px!important;right:16px!important;bottom:max(105px,calc(90px + env(safe-area-inset-bottom,0px)))!important;z-index:6000!important;max-width:420px!important;box-sizing:border-box!important;margin:0 auto!important;padding:20px!important;border:1px solid #49454f!important;border-radius:24px!important;background:#1b1b1b!important;color:#e6e1e5!important;box-shadow:0 8px 28px rgba(0,0,0,.4)!important;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif!important}.ficbook-error-panel p{margin:0!important;font-size:14px!important;line-height:1.5!important;overflow-wrap:anywhere!important;color:inherit!important}.ficbook-error-actions{display:flex!important;flex-wrap:wrap!important;gap:8px!important;margin-top:16px!important}.ficbook-error-panel .ficbook-error-action{display:inline-flex!important;align-items:center!important;justify-content:center!important;flex:1 1 auto!important;min-height:48px!important;min-width:0!important;padding:12px 18px!important;border:1px solid #938f99!important;border-radius:24px!important;box-sizing:border-box!important;background:transparent!important;color:#d0bcff!important;font:500 14px/1.4 system-ui,sans-serif!important;text-transform:none!important;letter-spacing:normal!important;white-space:normal!important;cursor:pointer!important;touch-action:manipulation!important}.ficbook-error-panel .ficbook-error-primary{border-color:#d0bcff!important;background:#d0bcff!important;color:#381e72!important}.ficbook-error-panel .ficbook-error-action:focus-visible{outline:2px solid #d0bcff!important;outline-offset:3px!important}.ficbook-error-panel .ficbook-error-action:active{filter:brightness(.85)!important}';
        (document.head || document.documentElement).appendChild(style);
    }
    window.addEventListener('ficbook-offline-error', event => {
        if (globalThis.FicbookOffline) return;
        installErrorStyles();
        errorPanel?.remove(); errorPanel = document.createElement('aside'); errorPanel.setAttribute('role','alert');
        errorPanel.className='ficbook-error-panel';
        const text = document.createElement('p'); text.textContent = event.detail; errorPanel.appendChild(text);
        const actions=document.createElement('div'); actions.className='ficbook-error-actions'; errorPanel.appendChild(actions);
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Повторить'; retry.className='ficbook-error-action ficbook-error-primary'; retry.addEventListener('click', () => { errorPanel?.remove(); errorPanel = null; if (window.dispatchEvent(new Event('ficbook-retry-reading', { cancelable:true }))) void rpc('retry-site').catch(() => {}); }); actions.appendChild(retry);
        const open = document.createElement('button'); open.type = 'button'; open.textContent = 'Скачанное'; open.className='ficbook-error-action'; open.addEventListener('click', () => { void rpc('open').catch(() => {}); }); actions.appendChild(open);
        document.body.appendChild(errorPanel);
    });
    window.addEventListener('ficbook-offline-clear', () => { errorPanel?.remove(); errorPanel = null; });
    FicbookCore.registerBackHandler(() => { if (!errorPanel?.isConnected) return false; errorPanel.remove(); errorPanel = null; return true; });
    const observer = new MutationObserver(records => {
        if (records.some(record => record.target.id === 'm3-search-row' || [...record.addedNodes].some(node => node.nodeType === 1 && (node.id === 'm3-top-bar' || node.id === 'm3-search-row' || node.id === 'm3-bottom-nav' || node.id === 'm3-book-card-root' || node.id === 'clean-reader-container' || node.id === 'm3-fab')))) requestAnimationFrame(()=>{attach();void takePending();});
    });
    observer.observe(document.documentElement, { childList:true, subtree:true });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { active?.controller.abort(); void syncProgress(); if (settingsTimer) void syncSettings(); } else { void restoreSettings(); void restoreNativeProgress(); } });
    window.addEventListener('pagehide', () => { active?.controller.abort(); void syncProgress(); if (settingsTimer) void syncSettings(); });
})();
