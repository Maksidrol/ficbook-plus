// Source/API-contract regressions, not Android runtime or Kotlin type checking.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const native = name => read('app/src/main/java/com/ficbook/app/' + name + '.kt');
const activity = native('MainActivity');
test('recreation restores its page while fresh launches use home and explicit links keep their target', () => {
    assert.match(activity, /val startUrl = restoredUrl\s*\?: intent/);
    assert.match(activity, /override fun onNewIntent[\s\S]*pendingStartUrl = target[\s\S]*pendingRestoreState = null/);
    assert.match(activity, /it\[it.currentIndex\]\.uri == url/);
    assert.match(activity, /parseState\(savedInstanceState\?\.getString\("geckoState"\), startUrl\)/);
    assert.doesNotMatch(activity,/browser_checkpoint|checkpointUrl/);
    assert(activity.includes('if (launcher) HOME_URL else deepLink'));
    const resume=activity.slice(activity.indexOf('override fun onResume'),activity.indexOf('override fun onStart'));
    assert.doesNotMatch(resume,/loadUri|loadInitial/);
    const pageStart=activity.slice(activity.indexOf('override fun onPageStart'),activity.indexOf('override fun onPageStop'));
    assert.doesNotMatch(pageStart,/coverUntilFirstPaint/,'Ordinary navigation must retain the compositor frame instead of covering the menus');
    assert.match(read('app/src/main/AndroidManifest.xml'), /android:launchMode="singleTop"/);
});
test('background recovery is deferred, bounded and uses saved state after foreground return', () => {
    const pause = activity.slice(activity.indexOf('override fun onPause'),activity.indexOf('override fun onResume'));
    assert.doesNotMatch(pause, /setActive\(false\)/, 'Paused but visible windows must remain active');
    for(const name of ['onCrash','onKill']) {
        const callback=activity.slice(activity.indexOf('override fun '+name),activity.indexOf('\n            }',activity.indexOf('override fun '+name)));
        assert.match(callback,/recovery.crashed\(session\)/);
        assert.match(callback, /if \(ownsSession\(session\)\)/, 'Closed popup callbacks must not reopen it');
        assert.doesNotMatch(callback,/session\.(open|loadUri)\(/);
    }
    const restore=activity.slice(activity.indexOf('private fun restoreSession'),activity.indexOf('private fun hideRecoveryNotice'));
    assert.match(restore,/target.restoreState\(state\)/);
    assert.match(restore,/backBridge.detach\(target\)/);
});
test('Gecko popup callback returns a new closed session and delegates loading to Gecko', () => {
    const callback = activity.slice(activity.indexOf('override fun onNewSession'), activity.indexOf('// Fallback:'));
    assert.match(callback, /val popup = GeckoSession\(\)/);
    assert.match(callback, /return GeckoResult.fromValue\(popup\)/);
    assert.doesNotMatch(callback, /\b(?:session|popup)\.(?:loadUri|open)\(/);
    assert.match(callback, /parentSessions.addLast\(session\)/);
    assert.match(activity, /override fun onCloseRequest[\s\S]*closePopup\(session\)/);
});
test('teardown cancels pending native work before releasing and closing sessions', () => {
    const destroy = activity.slice(activity.indexOf('override fun onDestroy'));
    for (const call of ['UpdateChecker.cancel(this)', 'recovery.close()', 'finishSiteCheck', 'backBridge.close()', 'prompts.close()', 'releaseSession()', 'it.close()']) assert(destroy.includes(call), call);
    assert(destroy.indexOf('destroyed = true') < destroy.indexOf('releaseSession()'));
});
test('Back bridge validates sender and response and has a bounded fallback', () => {
    const bridge = native('WebBackBridge');
    for (const guard of ['sender.session !== session', '!sender.isTopLevel()', 'ENV_TYPE_CONTENT_SCRIPT', 'sender.webExtension.id != extension.id', 'UrlPolicy.isFicbook(sender.url)', 'port !== request.port', 'data.opt("handled") !is Boolean', 'request.id']) assert(bridge.includes(guard), guard);
    assert.match(bridge, /handler.postDelayed\(timeout, 350\)/);
    assert.match(bridge, /coerceAtMost\(8\)/);
});
test('prompts dismiss their UI and prevent duplicate confirmation; picker uses SAF', () => {
    const prompts = native('BrowserPrompts');
    assert.match(prompts, /if \(prompt.isComplete\(\)\) return/);
    assert.match(prompts, /override fun onPromptDismiss/);
    assert.match(prompts, /Intent.ACTION_OPEN_DOCUMENT/);
    assert.match(prompts, /uris.all \{ it.scheme == "content" \}/);
    assert.match(prompts, /closed \|\| filePickerBusy/);
    assert.match(prompts, /filePicker.unregister\(\)/);
    assert(prompts.includes('MaterialAlertDialogBuilder(context)'));
    assert(prompts.includes('ContextThemeWrapper(activity, R.style.Theme_Ficbook_Messages)'));
    assert(!prompts.includes('android.app.AlertDialog') && !prompts.includes('AlertDialog.Builder(activity)'));
    assert(prompts.includes('prompt.confirm(ButtonPrompt.Type.POSITIVE)') && prompts.includes('prompt.confirm(ButtonPrompt.Type.NEGATIVE)'));
    assert(prompts.includes('prompt.confirm(input.text.toString())'));
    assert(prompts.includes('cancel = { prompt.confirm(AllowOrDeny.DENY) }'));
    assert(!activity.includes('Toast.makeText') && activity.includes('AppMessages(this)'));
    const themes=read('app/src/main/res/values/themes.xml');
    assert(themes.includes('parent="Theme.Material3.Dark.NoActionBar"'));
    assert(themes.includes('parent="android:Theme.Black.NoTitleBar"'));
});
test('updater cancels connections, validates APK and catches installer errors on the UI thread', () => {
    const updater = native('UpdateChecker');
    const job = updater.slice(updater.indexOf('private class Job'), updater.indexOf('private val jobs'));
    assert.match(job, /val cancelled = AtomicBoolean\(false\)/, 'Cancellation references must have an actual per-job declaration');
    const finallyBlock = updater.slice(updater.lastIndexOf('} finally {'));
    assert.doesNotMatch(finallyBlock, /ready\?\.delete/, 'Worker must not delete an APK already handed to the UI/installer');
    assert.match(updater, /post\(job, onUnavailable = \{ apk.delete\(\) \}\)/, 'Dropped installer callback must clean the validated APK');
    assert.match(updater, /if \(job.dialog\?\.isShowing != true\)/, 'A dismissed dialog must prevent installation before its listener runs');
    for (const guard of ['WeakReference(activity)', 'connection?.disconnect()', 'dialog.setOnDismissListener', 'partial.delete()', 'partial.renameTo(apk)', 'downloaded == release.size', 'archive.packageName == context.packageName', 'archiveCode > currentCode', 'signatures(archive) == expected', 'Build.SUPPORTED_ABIS', 'canRequestPackageInstalls()', 'instanceFollowRedirects = false']) assert(updater.includes(guard), guard);
    const launch = updater.slice(updater.indexOf('post(job, onUnavailable = { apk.delete() })'));
    assert.match(launch, /try \{[\s\S]*activity.startActivity[\s\S]*catch \(_: Exception\)/);
    assert.doesNotMatch(updater, /readNBytes/);
    assert.match(updater, /prerelease/);
});
test('clean debug configuration needs no release secrets and version/resource metadata agrees', () => {
    assert(activity.includes('controller.installBuiltIn(EXTENSION_PATH)'));
    assert(activity.includes('lastUpdateTime') && activity.includes('"apk_updated"'), 'Same-version APK updates must refresh the built-in extension');
    assert.match(native('App'), /preferredColorScheme\(GeckoRuntimeSettings.COLOR_SCHEME_DARK\)/, 'External auto-theme widgets need the forced runtime dark preference');
    const build = read('app/build.gradle.kts');
    assert.match(build, /if \(f.exists\(\)\) f.inputStream\(\).use/);
    assert.match(build, /if \(hasReleaseSigning\)/);
    assert.match(build, /applicationIdSuffix = "\.debug"/);
    const manifest = JSON.parse(read('app/src/main/assets/ficbook_extension/manifest.json'));
    const pkg = JSON.parse(read('package.json'));
    assert.equal(manifest.version, pkg.version);
    assert(build.includes('versionName = "' + manifest.version + '"'));
    assert(!read('app/src/main/res/values/themes.xml').includes('windowLayoutInDisplayCutoutMode'));
    assert(read('app/src/main/res/values-v28/themes.xml').includes('windowLayoutInDisplayCutoutMode'));
});
test('staged update SQL preserves the old book on rollback and publishes the whole book on commit', t => {
    let DatabaseSync;try { ({DatabaseSync}=require('node:sqlite')); } catch (_) { t.skip('node:sqlite requires a recent Node 22+');return; }
    const source=native('OfflineStore'),db=new DatabaseSync(':memory:');
    const statements=[...source.matchAll(/db[.]execSQL[(]"([^"]+)"/g)].map(match=>match[1]);
    const sql=value=>{assert(statements.includes(value),'Missing native SQL: '+value);return value;};
    const id='123',oldMeta=JSON.stringify({id,title:'Old book',chapters:[{id:'1'},{id:'2'}]}),newMeta=JSON.stringify({id,title:'New book',chapters:[{id:'1'},{id:'2'}],update:false});
    try {
        db.exec('PRAGMA auto_vacuum=INCREMENTAL');
        for(const statement of new Set(statements.filter(value=>value.startsWith('CREATE TABLE '))))db.exec(statement);
        db.prepare('INSERT INTO works VALUES(?,?,?,?,?,?)').run(id,oldMeta,'old','complete','',1);
        for(const part of ['1','2']){db.prepare('INSERT INTO chapters VALUES(?,?,?,?)').run(id,part,5,'old');db.prepare('INSERT INTO chapter_chunks VALUES(?,?,?,?)').run(id,part,0,'old-'+part);}
        const progress=JSON.stringify({fic_last_active_123:'2',fic_pos_123_2:'0.7'});db.prepare('INSERT INTO progress VALUES(?,?,?)').run(id,progress,100);
        db.prepare(sql('INSERT OR REPLACE INTO updates(work,meta,generation,complete_copy) VALUES(?,?,?,?)')).run(id,newMeta,'generation',1);
        const start=sql("UPDATE works SET token=?,status='downloading',error='',modified=? WHERE id=?");db.prepare(start).run('attempt',2,id);
        for(const part of ['1','2']){db.prepare('INSERT INTO update_chapters VALUES(?,?,?,?)').run(id,part,5,'generation');db.prepare('INSERT INTO update_chunks VALUES(?,?,?,?)').run(id,part,0,'new-'+part);}
        assert.equal(db.prepare('SELECT meta FROM works WHERE id=?').get(id).meta,oldMeta);
        const publish=()=>{
            for(const table of ['chapters','chapter_chunks'])db.prepare(sql('DELETE FROM '+table+' WHERE work=?')).run(id);
            db.prepare(sql('INSERT INTO chapters(work,part,bytes,generation) SELECT work,part,bytes,generation FROM update_chapters WHERE work=?')).run(id);
            db.prepare(sql('INSERT INTO chapter_chunks(work,part,seq,html) SELECT work,part,seq,html FROM update_chunks WHERE work=?')).run(id);
            db.prepare(sql('UPDATE works SET meta=? WHERE id=?')).run(newMeta,id);
            for(const table of ['update_chapters','update_chunks','updates'])db.prepare(sql('DELETE FROM '+table+' WHERE work=?')).run(id);
            db.prepare(sql("UPDATE works SET status='complete',error='',modified=? WHERE id=?")).run(3,id);
        };
        db.exec('BEGIN');publish();db.exec('ROLLBACK');
        assert.deepEqual(db.prepare('SELECT html FROM chapter_chunks ORDER BY part').all().map(row=>row.html),['old-1','old-2']);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM update_chunks').get().n,2);
        db.prepare(sql("UPDATE works SET status='paused',token=? WHERE status='downloading'")).run('restart');
        assert.equal(db.prepare('SELECT meta FROM works WHERE id=?').get(id).meta,oldMeta);
        db.prepare(start).run('resumed',2,id);
        db.exec('BEGIN');publish();db.exec('COMMIT');
        assert.equal(db.prepare('SELECT meta FROM works WHERE id=?').get(id).meta,newMeta);
        assert.deepEqual(db.prepare('SELECT html FROM chapter_chunks ORDER BY part').all().map(row=>row.html),['new-1','new-2']);
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM updates').get().n,0);assert.equal(db.prepare('SELECT data FROM progress WHERE work=?').get(id).data,progress);
        // The exact native vacuum statement frees pages without altering another book.
        const insert=db.prepare('INSERT INTO chapter_chunks VALUES(?,?,?,?)');for(let n=0;n<16;n++)insert.run('456','1',n,'x'.repeat(65536));
        const before=db.prepare('PRAGMA page_count').get().page_count;db.exec("DELETE FROM chapter_chunks WHERE work='456'");
        const vacuum=source.match(/"(PRAGMA incremental_vacuum[(]512[)])"/)[1];
        for(let n=0;n<128&&db.prepare('PRAGMA freelist_count').get().freelist_count>0;n++)db.prepare(vacuum).all();
        assert(db.prepare('PRAGMA page_count').get().page_count<before);assert.equal(db.prepare('SELECT data FROM progress WHERE work=?').get(id).data,progress);
        assert.equal(db.prepare('SELECT html FROM chapter_chunks WHERE work=? AND part=?').get(id,'2').html,'new-2');
    } finally {db.close();}
});
