const fs = require('node:fs');
const path = require('node:path');
const dep = require('./dependencies.cjs');
const acorn = dep('acorn');
const walk = dep('acorn-walk');
const { Linter } = dep('eslint');
const browserGlobals = dep('globals').browser;
const linter = new Linter();
const { registerDynamicLanguage, parse } = dep('@ast-grep/napi');
registerDynamicLanguage({ kotlin: dep('@ast-grep/lang-kotlin') });
const root = path.resolve(__dirname, '..');
function files(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
        ? files(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
}
let count = 0;
const coreSource = fs.readFileSync(path.join(root, 'app/src/main/assets/ficbook_extension/ficbook_core.js'), 'utf8');
const coreMethods = new Set();
walk.simple(acorn.parse(coreSource, { ecmaVersion: 'latest' }), { AssignmentExpression(node) {
    if (node.left.property?.name === 'FicbookCore') node.right.arguments[0].properties.forEach(property => coreMethods.add(property.key.name));
} });
for (const file of files(path.join(root, 'app/src/main'))) {
    const source = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.js')) {
        const ast = acorn.parse(source, { ecmaVersion: 'latest' });
        if (!file.includes(path.sep + 'vendor' + path.sep)) {
            const errors = linter.verify(source, [{ languageOptions: { ecmaVersion: 'latest', sourceType: 'script',
                globals: { ...browserGlobals, browser: 'readonly', FicbookCore: 'readonly', FicbookProgress: 'readonly', DOMPurify: 'readonly' } },
                rules: { 'no-undef': 'error' } }]);
            if (errors.length) throw new Error(file + ': ' + errors.map(error => error.line + ': ' + error.message).join('\n'));
            walk.simple(ast, { MemberExpression(node) {
                if (node.object.name === 'FicbookCore' && !node.computed && !coreMethods.has(node.property.name)) {
                    throw new Error(file + ': Unknown Core API: ' + node.property.name);
                }
            } });
        }
    }
    else if (file.endsWith('.kt')) {
        const tree = parse('kotlin', source).root();
        const errors = tree.findAll({ rule: { kind: 'ERROR' } });
        if (errors.length) throw new Error(file + ': Kotlin syntax errors: ' + errors.map(node => node.text()).join('\n'));
    } else if (file.endsWith('.json')) JSON.parse(source);
    else continue;
    count++;
}
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'app/src/main/assets/ficbook_extension/manifest.json')));
for (const entry of manifest.content_scripts) for (const file of entry.js) {
    if (!fs.existsSync(path.join(root, 'app/src/main/assets/ficbook_extension', file))) throw new Error('Missing script: ' + file);
}
for (const name of new Set(['download_worker.html',manifest.background?.page].filter(Boolean))) {
    const folder=path.join(root,'app/src/main/assets/ficbook_extension'),page=path.join(folder,name);
    if(!fs.existsSync(page))throw new Error('Missing background page');
    for(const [,file] of fs.readFileSync(page,'utf8').matchAll(/<script[^>]*src="([^"]+)"/g))if(!fs.existsSync(path.join(folder,file)))throw new Error('Missing worker script: '+file);
}
console.log('Parsed ' + count + ' JS/Kotlin/JSON sources and checked extension script paths. Kotlin type checking was not performed.');
