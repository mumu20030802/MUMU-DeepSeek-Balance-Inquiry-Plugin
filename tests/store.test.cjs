const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve));
};

async function main() {
  let moduleDefinition;
  const intervals = [];
  const windowListeners = new Map();
  const documentListeners = new Map();
  let accountView = { status: 'credential-stored' };
  let accountFailed = false;
  let calls = 0;
  let nextBalance = '5.4790000000';
  let nextBonus = '0';
  let refuse = false;
  let accessCleanup;
  let registration;
  const events = new Map();

  const windowObject = {
    __ModuleLoader__: {
      load(definition) {
        moduleDefinition = definition;
      },
    },
    addEventListener(name, listener) {
      windowListeners.set(name, listener);
    },
    removeEventListener(name) {
      windowListeners.delete(name);
    },
    setInterval(callback, ms) {
      intervals.push({ callback, ms });
      return intervals.length;
    },
    clearInterval() {},
  };
  const documentObject = {
    visibilityState: 'visible',
    addEventListener(name, listener) {
      documentListeners.set(name, listener);
    },
    removeEventListener(name) {
      documentListeners.delete(name);
    },
  };

  vm.runInNewContext(
    fs.readFileSync(path.join(root, 'client.js'), 'utf8'),
    {
      window: windowObject,
      document: documentObject,
      console,
      queueMicrotask,
      setTimeout,
      clearTimeout,
    },
    { filename: 'client.js' },
  );
  const plugin = moduleDefinition.factory(() => ({ createElement() {} }));

  const ctx = {
    effect(callback) {
      const dispose = callback();
      return () => {
        if (typeof dispose === 'function') dispose();
      };
    },
    on(name, listener) {
      events.set(name, listener);
      return () => {
        if (events.get(name) === listener) events.delete(name);
      };
    },
    locale: {
      getSnapshot: () => ({ active: 'zh-CN' }),
      register() {
        return () => {};
      },
    },
    slots: {
      inject(name, callback) {
        return callback();
      },
      register(options, Component) {
        registration = { options, Component };
        return () => {};
      },
    },
    remoteAccess: {
      whenAccess(action, callback) {
        accessCleanup = callback();
      },
    },
    accountUi: {
      getSnapshot: () => ({ view: accountView, failed: accountFailed }),
      clientMetadata: (locale) => ({ version: 'test', locale, timezoneOffsetSeconds: 0 }),
    },
    remote: {
      account: {
        async getBalance() {
          calls += 1;
          await Promise.resolve();
          if (refuse) return { ok: false };
          return {
            ok: true,
            value: {
              status: 'ready',
              value: [{ currency: 'CNY', balance: nextBalance }],
              bonusWallets: [{ currency: 'CNY', balance: nextBonus }],
            },
          };
        },
      },
    },
  };

  plugin.apply(ctx);
  const store = registration.options.inject().store;
  assert.equal(registration.options.name, 'conversation.composer.dock');
  assert.equal(registration.options.id, 'account-balance');
  assert.equal(registration.options.order, -1);
  assert.equal(registration.options.locale, 'accountBalance');
  await flush();
  assert.equal(store.getState().phase, 'ready');
  assert.equal(store.getState().wallets[0].balance, '5.4790000000');
  assert.equal(calls, 1);
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].ms, 30000);

  // The manual refresh reads the newly changed account value.
  nextBalance = '4.2810000000';
  await store.refresh();
  await flush();
  assert.equal(store.getState().wallets[0].balance, '4.2810000000');
  assert.equal(calls, 2);

  // A manual click exposes a refreshing state so it does not look inert.
  const manual = store.refresh(true);
  assert.equal(store.getState().refreshing, true);
  await manual;
  await flush();
  assert.equal(store.getState().refreshing, false);
  assert.equal(calls, 3);

  // The 30s poll and the shared Settings refresh event both re-read.
  nextBalance = '4.1000000000';
  intervals[0].callback();
  await flush();
  assert.equal(store.getState().wallets[0].balance, '4.1000000000');
  assert.equal(calls, 4);
  nextBalance = '4.0500000000';
  await events.get('account-ui/refresh')();
  await flush();
  assert.equal(store.getState().wallets[0].balance, '4.0500000000');
  assert.equal(calls, 5);

  // An account stream change with no stored credential shows --, not a stale number.
  accountView = { status: 'signed-out' };
  events.get('account-ui/change')();
  await flush();
  assert.equal(store.getState().phase, 'signed-out');
  assert.equal(store.getState().wallets.length, 0);
  assert.equal(calls, 5);

  accountView = { status: 'credential-stored' };
  events.get('account-ui/change')();
  await flush();
  assert.equal(store.getState().phase, 'ready');
  assert.equal(calls, 6);

  // A failed read clears the visible number and enters the retryable failed state.
  refuse = true;
  await store.refresh();
  await flush();
  assert.equal(store.getState().phase, 'failed');
  assert.equal(store.getState().wallets.length, 0);
  assert.equal(store.getState().canRetry, true);
  refuse = false;
  nextBalance = '3.9900000000';
  await store.refresh();
  await flush();
  assert.equal(store.getState().phase, 'ready');
  assert.equal(store.getState().wallets[0].balance, '3.9900000000');

  // No credential -> loading, without an extra Remote call.
  accountView = undefined;
  const callsBefore = calls;
  events.get('account-ui/change')();
  await flush();
  assert.equal(store.getState().phase, 'loading');
  assert.equal(calls, callsBefore);

  // A failed account stream with no credential is a non-retryable error, not endless loading.
  accountFailed = true;
  events.get('account-ui/change')();
  await flush();
  assert.equal(store.getState().phase, 'failed');
  assert.equal(store.getState().canRetry, false);
  assert.equal(calls, callsBefore);

  // Recovering the account stream restores the balance.
  accountView = { status: 'credential-stored' };
  accountFailed = false;
  events.get('account-ui/change')();
  await flush();
  assert.equal(store.getState().phase, 'ready');

  // Start/stop must clean up listeners and timers when access is revoked.
  if (typeof accessCleanup === 'function') accessCleanup();
  assert.equal(events.has('account-ui/refresh'), false);
  assert.equal(events.has('account-ui/change'), false);
  assert.equal(windowListeners.has('focus'), false);
  assert.equal(documentListeners.has('visibilitychange'), false);

  console.log('Store tests passed: initial read, manual refresh, 30s poll, Settings refresh event, sign-out, failure, cleanup.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
