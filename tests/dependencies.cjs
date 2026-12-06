const path = require('node:path');
module.exports = name => require(require.resolve(name, {
    paths: [process.env.FICBOOK_TEST_DEPS || path.resolve(__dirname, '..')]
}));
