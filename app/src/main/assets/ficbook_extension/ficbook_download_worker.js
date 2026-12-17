(() => {
    'use strict';
    globalThis.FicbookDownloadWorker = true;
    let running = null, lastStatus = null;
    function ready() {
        if (globalThis.FicbookCore?.offlineAvailable() && globalThis.FicbookDownloads?.parserReady() && !running) {
            FicbookCore.postWorkerMessage({type:'worker-ready'});
        }
    }
    addEventListener('ficbook-download-status',event => { lastStatus = {...event.detail}; });
    addEventListener('ficbook-native-ready',ready);
    addEventListener('DOMContentLoaded',ready);
    addEventListener('ficbook-native-disconnected',() => { if (running) { running.cancelled = true; void globalThis.FicbookDownloads.pauseDownload(running.work); } });
    addEventListener('ficbook-worker-command',event => {
        const command = event.detail;
        if (command.op === 'pause') { if (command.runId && command.runId !== running?.runId) return; if (running) running.cancelled = true; if (globalThis.FicbookDownloads) void globalThis.FicbookDownloads.pauseDownload(command.work); return; }
        if (command.op !== 'start' || running || !/^(?:[0-9]{1,20}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(command.work || '')) return;
        running = command; globalThis.FicbookDownloadRunId = command.runId; lastStatus = null;
        void (async() => {
            try {
                let known = null;
                try { known = await FicbookCore.requestNative(command.update ? 'download-state' : 'work',{work:command.work,token:''}); } catch (_) {}
                if (command.cancelled) { lastStatus={work:command.work,state:'paused',stored:!!known,saved:known?.saved || 0,total:known?.chapters?.length || 0,error:'',text:'Загрузка приостановлена'}; return; }
                if (known?.status==='complete' && !known.update && command.update!==true) { lastStatus={work:command.work,state:'complete',stored:true,saved:known.saved,total:known.chapters.length,title:known.title,error:'',text:'Скачано'}; return; }
                const update=command.update===true || known?.update===true;
                if (update && !known?.staged) { try { known=await FicbookCore.requestNative('download-state',{work:command.work,token:''}); } catch (_) {} }
                if (command.cancelled) { lastStatus={work:command.work,state:'paused',stored:!!known,saved:known?.saved || 0,total:known?.chapters?.length || 0,error:'',text:'Загрузка приостановлена'}; return; }
                await globalThis.FicbookDownloads.download(command.work,update,known);
            } catch (error) { lastStatus = {work:command.work,state:'paused',saved:0,total:0,error:error.message,text:'Ошибка загрузки'}; }
            finally {
                FicbookCore.postWorkerMessage({type:'worker-finished',runId:command.runId,detail:lastStatus || {work:command.work,state:'paused',saved:0,total:0,error:'Загрузка прервана',text:'Загрузка приостановлена'}});
                running = null; ready();
            }
        })();
    });
})();
