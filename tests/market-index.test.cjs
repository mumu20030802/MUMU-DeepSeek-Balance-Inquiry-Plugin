const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8'));

assert.equal(index.format, 1);
assert.ok(index.title && index.title.en);
assert.ok(Array.isArray(index.plugins) && index.plugins.length >= 1);
const plugin = index.plugins.find((entry) => entry.name === manifest.name);
assert.ok(plugin, 'index must list this package');
assert.ok(plugin.title && plugin.title.en);
assert.ok(plugin.description && plugin.description.zh);
assert.equal(plugin.author, 'MUMU');
assert.equal(plugin.repository.url, 'https://github.com/mumu20030802/MUMU-DeepSeek-Balance-Inquiry-Plugin');
assert.ok(Array.isArray(plugin.versions) && plugin.versions.length >= 1);
const version = plugin.versions.find((entry) => entry.version === manifest.version);
assert.ok(version, 'index must list the manifest version');
assert.ok(Number.isInteger(version.publishTimestamp) && version.publishTimestamp > 1700000000);
assert.equal(version.source.type, 'git');
assert.equal(version.source.url, plugin.repository.url);
assert.match(version.source.commit, /^[0-9a-f]{40}$/);
assert.equal(version.engines.dsh, manifest.engines.dsh);
assert.ok(fs.existsSync(path.join(root, plugin.icon)), 'index icon must exist beside the index');

console.log('Market index tests passed: package, version, Git source and icon.');
