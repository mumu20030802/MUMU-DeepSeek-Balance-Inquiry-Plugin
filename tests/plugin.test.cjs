const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
let moduleDefinition;

vm.runInNewContext(
  fs.readFileSync(path.join(root, 'client.js'), 'utf8'),
  {
    window: {
      __ModuleLoader__: {
        load(definition) {
          moduleDefinition = definition;
        },
      },
    },
    console,
  },
  { filename: 'client.js' },
);

assert.equal(moduleDefinition.id, 'mumu-deepseek-balance-inquiry-plugin');
const plugin = moduleDefinition.factory((id) => {
  if (id === 'react') return { createElement() {} };
  if (id === 'react-dom') return { createPortal() {} };
  throw new Error('Unexpected module: ' + id);
});
const { formatBalance, formatWallets, hasPositiveBalance, buildView } = plugin.__test;

assert.equal(formatBalance('0', '¥'), '¥0.00');
assert.equal(formatBalance('0.00', '¥'), '¥0.00');
assert.equal(formatBalance('0.009', '¥'), '<¥0.01');
assert.equal(formatBalance('0.019', '¥'), '¥0.01');
assert.equal(formatBalance('5.479', '¥'), '¥5.47');
assert.equal(formatBalance('5.475', '¥'), '¥5.47');
assert.equal(formatBalance('5.48', '¥'), '¥5.48');
assert.equal(formatBalance('1234.567', '¥'), '¥1,234.56');
assert.equal(formatBalance('1.005', '$'), '$1.00');
assert.equal(formatBalance('-0.004', '¥'), '-¥0.01');
assert.equal(formatBalance('-0.014', '¥'), '-¥0.01');
assert.equal(formatBalance('-1.235', '¥'), '-¥1.24');
assert.equal(formatBalance('-1.234', '¥'), '-¥1.23');
assert.equal(formatBalance('-999.999', '¥'), '-¥1,000.00');
assert.equal(formatBalance('not-a-number', '¥'), null);

assert.equal(formatWallets([
  { currency: 'CNY', balance: '12.34' },
  { currency: 'USD', balance: '1.20' },
]), '¥12.34 $1.20');
assert.equal(formatWallets([]), null);
assert.equal(hasPositiveBalance('0'), false);
assert.equal(hasPositiveBalance('0.0001'), true);
assert.equal(hasPositiveBalance('-0.1'), false);
assert.equal(hasPositiveBalance('1.2'), true);

const table = {
  balance: '余额',
  topUp: '充值余额',
  bonus: '赠送余额',
  source: '来自 DeepSeek Harness 账号',
  loading: '正在读取账号余额',
  signedOut: '登录后查看账号余额',
  unavailable: '余额暂不可用',
  refreshFailed: '余额刷新失败，点击重试',
  accountUnavailable: '账号状态暂不可用，请在「设置 → 账号与余额」中重试',
  clickToRefresh: '点击刷新',
};
const t = (key) => table[key];
const ready = buildView({
  phase: 'ready',
  wallets: [{ currency: 'CNY', balance: '5.479' }],
  bonusWallets: [{ currency: 'CNY', balance: '1.005' }],
}, t);
assert.equal(ready.value, '¥5.47');
assert.match(ready.title, /充值余额 ¥5\.47/);
assert.match(ready.title, /赠送余额 ¥1\.00/);
assert.equal(ready.ariaLabel, '余额 ¥5.47. 点击刷新');
assert.equal(ready.interactive, true);

const noBonus = buildView({
  phase: 'ready',
  wallets: [{ currency: 'CNY', balance: '12.34' }],
  bonusWallets: [{ currency: 'CNY', balance: '0' }],
}, t);
assert.doesNotMatch(noBonus.title, /赠送余额/);
assert.equal(buildView({ phase: 'loading', wallets: [], bonusWallets: [] }, t).value, '…');
assert.equal(buildView({ phase: 'signed-out', wallets: [], bonusWallets: [] }, t).value, '--');
assert.equal(buildView({ phase: 'failed', wallets: [], bonusWallets: [] }, t).value, '--');
assert.equal(buildView({ phase: 'loading', wallets: [], bonusWallets: [] }, t).interactive, false);
assert.equal(buildView({ phase: 'signed-out', wallets: [], bonusWallets: [] }, t).interactive, false);
const streamFailed = buildView({ phase: 'failed', wallets: [], bonusWallets: [], canRetry: false }, t);
assert.equal(streamFailed.interactive, false);
assert.equal(streamFailed.title, table.accountUnavailable);
const requestFailed = buildView({ phase: 'failed', wallets: [], bonusWallets: [], canRetry: true }, t);
assert.equal(requestFailed.interactive, true);
assert.equal(requestFailed.title, table.refreshFailed);

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.equal(manifest.name, 'mumu-deepseek-balance-inquiry-plugin');
assert.equal(manifest.type, 'module');
assert.equal(manifest.exports['./client'], './client.js');
assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
assert.equal(manifest.dsh.client.platform, 'web');
assert.ok(manifest.engines.dsh.includes('0.3.0'));
for (const locale of ['en', 'zh']) {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'locale', `${locale}.json`), 'utf8'));
  assert.ok(data.meta.title.length > 0);
  assert.ok(data.meta.description.length > 20);
  assert.equal('detail' in data.meta, false);
}
const icon = fs.readFileSync(path.join(root, 'icon.png'));
assert.ok(icon.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
assert.ok(icon.length < 256 * 1024);
assert.equal(icon.readUInt32BE(16), 256);
assert.equal(icon.readUInt32BE(20), 256);
assert.equal(fs.existsSync(path.join(root, 'icon.svg')), false);
assert.ok(fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8').includes("name: 'mumu-deepseek-balance-inquiry-plugin'"));
assert.deepEqual(Array.from(plugin.inject.slice(0, 3)), ['slots', 'locale', 'remote']);

console.log('Plugin tests passed: balance formatting, badge states, manifest, locale, icon and patch.');
