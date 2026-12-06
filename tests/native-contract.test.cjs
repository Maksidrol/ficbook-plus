// Source/API-contract regressions, not Android runtime or Kotlin type checking.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const native = name => read('app/src/main/java/com/ficbook/app/' + name + '.kt');
const activity = native('MainActivity');
test('restoration precedes original deep link; fresh intents replace pending restore', () => {
    assert.match(activity, /val startUrl = restoredUrl\s*\?: intent/);
    assert.match(activity, /override fun onNewIntent[\s\S]*pendingStartUrl = target[\s\S]*pendingRestoreState = null/);
    assert.match(activity, /state\[state.currentIndex\]\.uri == startUrl/);
    assert.match(read('app/src/main/AndroidManifest.xml'), /android:launchMode="singleTop"/);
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
    for (const call of ['UpdateChecker.cancel(this)', 'backBridge.close()', 'prompts.close()', 'releaseSession()', 'it.close()']) assert(destroy.includes(call), call);
    assert(destroy.indexOf('destroyed = true') < destroy.indexOf('releaseSession()'));
    for (const name of ['onCrash', 'onKill']) {
        const callback = activity.slice(activity.indexOf('override fun ' + name), activity.indexOf('\n            }', activity.indexOf('override fun ' + name)));
        assert.match(callback, /if \(ownsSession\(session\)\)/, 'Closed popup callbacks must not reopen it');
    }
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
