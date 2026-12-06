const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const dep = require('./dependencies.cjs');
const { JSDOM } = dep('jsdom');
const acorn = dep('acorn'), walk = dep('acorn-walk');
const assets = path.resolve(__dirname, '../app/src/main/assets/ficbook_extension');
function environment(browser) {
    const dom = new JSDOM('<!doctype html><p>Test</p>', { url: 'https://ficbook.net/readfic/123/1', runScripts: 'outside-only' });
    const w = dom.window;
    Object.assign(w, { fetch, TextDecoder, TextEncoder, AbortController, DOMException });
    if (browser) w.browser = browser;
    w.eval(fs.readFileSync(path.join(assets, 'vendor/purify.min.js'), 'utf8'));
    w.eval(fs.readFileSync(path.join(assets, 'ficbook_core.js'), 'utf8'));
    return { dom, w, core: w.FicbookCore };
}
test('one route classifier handles work/chapter IDs and excludes service paths', () => {
    const { dom, core } = environment();
    for (const value of ['/readfic/123', '/readfic/my-work', '/readfic/0196ed0b-bec4-75cd-b2fe-b86c627881bd', '/readfic/my-work/123', '/readfic/123/456/']) assert(core.readRoute(value), value);
    for (const value of ['/', '/login', '/readfic/123/comments', '/readfic/123/download', '/readfic/123/456/comments', '/readfic/']) assert.equal(core.readRoute(value), null, value);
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
    const value = '<p><strong>Text</strong><a href="java&#x09;script:alert(1)" onclick="alert(2)">link</a><svg><a xlink:href="javascript:alert(3)">bad</a></svg><iframe srcdoc="bad"></iframe><span style="position:fixed">safe</span></p>';
    const d = new w.DOMParser().parseFromString(core.sanitizeHtml(value), 'text/html');
    assert.equal(d.querySelector('strong').textContent, 'Text');
    assert.equal(d.querySelector('a').getAttribute('href'), null);
    assert.equal(d.querySelector('[onclick], [style], svg, iframe'), null);
    assert.equal(core.sanitizeHtml('<img src=x onerror=alert(1)>').includes('onerror'), false);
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
    Object.defineProperty(w.document, 'visibilityState', { value: 'visible' });
    let closes = 0;
    const remove = core.registerBackHandler(() => { closes++; return true; });
    listener({ type: 'back', id: -1 }); listener({ type: 'install', id: 1 }); assert.equal(messages.length, 0);
    listener({ type: 'back', id: 1 }); assert.equal(closes, 1); assert.equal(messages[0].handled, true);
    remove(); listener({ type: 'back', id: 2 }); assert.equal(messages[1].handled, false);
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
    assert.equal(ports[1].messages[0].handled, true);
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
    const { dom, core } = environment();
    try {
        await assert.rejects(core.fetchHtml('http://127.0.0.1:' + server.address().port + '/', { timeoutMs: 100 }), error => ['TimeoutError', 'AbortError'].includes(error.name));
        const controller = new AbortController();
        const request = core.fetchHtml('http://127.0.0.1:' + server.address().port + '/', { signal: controller.signal });
        setTimeout(() => controller.abort(), 30);
        await assert.rejects(request, error => error.name === 'AbortError');
    } finally { dom.window.close(); sockets.forEach(socket => socket.destroy()); await new Promise(resolve => server.close(resolve)); }
});
