window.__ModuleLoader__.load({
  id: 'mumu-deepseek-balance-inquiry-plugin',
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const h = React.createElement;

    const NS = 'accountBalance';
    const POLL_INTERVAL_MS = 30000;
    const FOCUS_REFRESH_GAP_MS = 4000;
    const MANUAL_REFRESH_MIN_MS = 350;

    const strings = {
      en: {
        balance: 'Balance',
        topUp: 'Top-up balance',
        bonus: 'Granted balance',
        source: 'From your DeepSeek Harness account',
        loading: 'Loading account balance',
        signedOut: 'Sign in to view your account balance',
        unavailable: 'Balance unavailable',
        refreshFailed: 'Balance refresh failed. Click to try again',
        accountUnavailable: 'Account status unavailable. Open Settings → Account to retry',
        clickToRefresh: 'Click to refresh',
      },
      zh: {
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
      },
    };

    function parseBalance(raw) {
      if (raw === null || raw === undefined) return null;
      const text = String(raw).trim();
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(text)) return null;
      const negative = text.charAt(0) === '-';
      const unsigned = text.charAt(0) === '+' || negative ? text.slice(1) : text;
      const dot = unsigned.indexOf('.');
      const integer = (dot < 0 ? unsigned : unsigned.slice(0, dot)).replace(/^0+(?=\d)/, '');
      const fraction = dot < 0 ? '' : unsigned.slice(dot + 1);
      return { negative, integer, fraction };
    }

    function isZero(parts) {
      return /^0+$/.test(parts.integer) && /^0*$/.test(parts.fraction);
    }

    function isBelowOneCent(parts) {
      if (parts.integer !== '0') return false;
      const fraction = parts.fraction.padEnd(3, '0');
      return fraction.slice(0, 2) === '00' && /[1-9]/.test(fraction.slice(2));
    }

    function addCommas(digits) {
      return String(digits).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function incrementDigits(digits) {
      const chars = digits.split('');
      let carry = true;
      for (let index = chars.length - 1; index >= 0 && carry; index--) {
        const next = Number(chars[index]) + 1;
        chars[index] = next === 10 ? '0' : String(next);
        carry = next === 10;
      }
      if (carry) chars.unshift('1');
      return chars.join('');
    }

    /**
     * Mirror the Platform Web currency formatter used by Account settings:
     * positive amounts are truncated (big.js roundDown) to cents, sub-cent
     * positives become <¥0.01, and negatives are rounded half-up with a
     * minimum displayed magnitude of 0.01.
     */
    function formatBalance(amount, symbol) {
      const parts = parseBalance(amount);
      if (parts === null) return null;
      if (isZero(parts)) return symbol + '0.00';
      if (parts.negative) {
        if (isBelowOneCent(parts)) return '-' + symbol + '0.01';
        let cents = Number((parts.fraction + '00').slice(0, 2));
        const next = parts.fraction.charAt(2);
        if (next !== '' && next >= '5') cents += 1;
        let integer = parts.integer;
        if (cents >= 100) {
          cents -= 100;
          integer = incrementDigits(integer);
        }
        return '-' + symbol + addCommas(integer) + '.' + String(cents).padStart(2, '0');
      }
      if (isBelowOneCent(parts)) return '<' + symbol + '0.01';
      const cents = (parts.fraction + '00').slice(0, 2);
      return symbol + addCommas(parts.integer) + '.' + cents;
    }

    function walletSymbol(wallet) {
      return wallet && wallet.currency === 'CNY' ? '¥' : '$';
    }

    function formatWallets(wallets) {
      if (!Array.isArray(wallets) || wallets.length === 0) return null;
      const parts = [];
      for (const wallet of wallets) {
        const value = formatBalance(wallet && wallet.balance, walletSymbol(wallet));
        if (value === null) return null;
        parts.push(value);
      }
      return parts.join(' ');
    }

    function hasPositiveBalance(raw) {
      const parts = parseBalance(raw);
      return parts !== null && !parts.negative && !isZero(parts);
    }

    /**
     * One balance reader shared by the badge. It reads through Harness's own
     * account Remote (the same source as Settings → Account balance), and is
     * kept in sync with the account plugin's stream/refresh events.
     */
    function createStore(ctx) {
      let state = {
        phase: 'loading',
        wallets: [],
        bonusWallets: [],
        refreshing: false,
        updatedAt: 0,
        canRetry: false,
      };
      const listeners = new Set();
      let disposed = false;
      let inFlight = null;
      let pending = false;
      let lastAttempt = 0;
      let accountRevision = 0;

      const setState = (patch) => {
        if (disposed) return;
        state = { ...state, ...patch };
        for (const listener of [...listeners]) listener();
      };

      const failedState = (canRetry) => ({
        phase: 'failed',
        wallets: [],
        bonusWallets: [],
        refreshing: false,
        updatedAt: state.updatedAt,
        canRetry,
      });

      const requestRefresh = (source = 'auto') => {
        if (disposed) return Promise.resolve();
        if (inFlight) {
          pending = true;
          return inFlight;
        }

        const snapshot = ctx.accountUi.getSnapshot();
        const view = snapshot && snapshot.view;
        if (!view) {
          if (snapshot && snapshot.failed) {
            if (state.phase !== 'failed' || state.canRetry !== false || state.refreshing) {
              setState(failedState(false));
            }
          } else if (state.phase !== 'loading' || state.refreshing) {
            setState({ phase: 'loading', wallets: [], bonusWallets: [], refreshing: false, canRetry: false });
          }
          return Promise.resolve();
        }
        if (view.status !== 'credential-stored') {
          if (state.phase !== 'signed-out' || state.wallets.length > 0 || state.refreshing) {
            setState({ phase: 'signed-out', wallets: [], bonusWallets: [], refreshing: false, canRetry: false });
          }
          return Promise.resolve();
        }

        let metadata;
        try {
          metadata = ctx.accountUi.clientMetadata(ctx.locale.getSnapshot().active);
        } catch (error) {
          console.error('[dsh-account-balance] cannot build account client metadata', error);
          setState(failedState(true));
          return Promise.resolve();
        }

        const myRevision = accountRevision;
        const startedAt = Date.now();
        lastAttempt = startedAt;
        setState({ refreshing: true });

        const run = (async () => {
          let next;
          try {
            const result = await ctx.remote.account.getBalance(metadata);
            if (myRevision !== accountRevision) {
              pending = true;
              return;
            }
            if (!result || !result.ok) {
              throw new Error('Harness account balance request was refused');
            }
            const value = result.value;
            if (value === null) {
              next = { phase: 'signed-out', wallets: [], bonusWallets: [], refreshing: false, updatedAt: state.updatedAt, canRetry: false };
            } else if (value && value.status === 'ready') {
              next = {
                phase: 'ready',
                wallets: Array.isArray(value.value) ? value.value : [],
                bonusWallets: Array.isArray(value.bonusWallets) ? value.bonusWallets : [],
                refreshing: false,
                updatedAt: Date.now(),
                canRetry: false,
              };
            } else {
              next = failedState(true);
            }
          } catch (error) {
            console.error('[dsh-account-balance] balance refresh failed', error);
            if (myRevision === accountRevision) next = failedState(true);
          } finally {
            if (source === 'manual') {
              const remaining = MANUAL_REFRESH_MIN_MS - (Date.now() - startedAt);
              if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
            }
            inFlight = null;
          }

          if (next) setState(next);
        })();
        inFlight = run;
        void run.finally(() => {
          if (disposed || !pending) return;
          pending = false;
          queueMicrotask(() => { void requestRefresh(); });
        });
        return run;
      };

      const subscribe = (listener) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      };

      const getState = () => state;

      const start = () => {
        // Account availability changes also arrive here, so state is re-read
        // after sign-in, sign-out, and credential replacement.
        const offAccountChange = ctx.effect(
          () => ctx.on('account-ui/change', () => {
            accountRevision += 1;
            void requestRefresh();
          }),
          'account-balance: account change',
        );
        const offAccountRefresh = ctx.effect(
          () => ctx.on('account-ui/refresh', () => requestRefresh()),
          'account-balance: account refresh',
        );

        const refreshAfterIdle = () => {
          if (Date.now() - lastAttempt > FOCUS_REFRESH_GAP_MS) void requestRefresh();
        };
        const onVisibility = () => {
          if (document.visibilityState === 'visible') refreshAfterIdle();
        };
        window.addEventListener('focus', refreshAfterIdle);
        document.addEventListener('visibilitychange', onVisibility);
        const timer = window.setInterval(() => {
          if (document.visibilityState !== 'hidden') void requestRefresh();
        }, POLL_INTERVAL_MS);

        void requestRefresh();

        return () => {
          disposed = true;
          if (typeof offAccountChange === 'function') offAccountChange();
          if (typeof offAccountRefresh === 'function') offAccountRefresh();
          window.removeEventListener('focus', refreshAfterIdle);
          document.removeEventListener('visibilitychange', onVisibility);
          window.clearInterval(timer);
          listeners.clear();
        };
      };

      return {
        getState,
        subscribe,
        refresh: (manual = false) => requestRefresh(manual ? 'manual' : 'auto'),
        start,
      };
    }

    function buildView(state, t) {
      if (state.phase === 'ready') {
        const value = formatWallets(state.wallets);
        if (value !== null) {
          const lines = [`${t('topUp')} ${value}`];
          const positiveBonus = state.bonusWallets.filter(wallet => hasPositiveBalance(wallet && wallet.balance));
          if (positiveBonus.length > 0) {
            const bonus = formatWallets(positiveBonus);
            if (bonus !== null) lines.push(`${t('bonus')} ${bonus}`);
          }
          lines.push(t('source'), t('clickToRefresh'));
          return {
            phase: 'ready',
            value,
            title: lines.join('\n'),
            ariaLabel: `${t('balance')} ${value}. ${t('clickToRefresh')}`,
            interactive: true,
          };
        }
        return {
          phase: 'failed',
          value: '--',
          title: t('unavailable'),
          ariaLabel: `${t('balance')} ${t('unavailable')}`,
          interactive: true,
        };
      }
      if (state.phase === 'loading') {
        return {
          phase: 'loading',
          value: '…',
          title: t('loading'),
          ariaLabel: `${t('balance')} ${t('loading')}`,
          interactive: false,
        };
      }
      if (state.phase === 'signed-out') {
        return {
          phase: 'signed-out',
          value: '--',
          title: t('signedOut'),
          ariaLabel: `${t('balance')} ${t('signedOut')}`,
          interactive: false,
        };
      }
      const canRetry = Boolean(state.canRetry);
      return {
        phase: 'failed',
        value: '--',
        title: t(canRetry ? 'refreshFailed' : 'accountUnavailable'),
        ariaLabel: `${t('balance')} ${t(canRetry ? 'refreshFailed' : 'accountUnavailable')}`,
        interactive: canRetry,
      };
    }

    function WalletIcon() {
      return h(
        'svg',
        {
          className: 'dsh-account-balance-icon',
          viewBox: '0 0 16 16',
          width: 14,
          height: 14,
          'aria-hidden': 'true',
          focusable: 'false',
        },
        h('rect', {
          x: 1.75, y: 4.25, width: 12.5, height: 9.5, rx: 2.4,
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.35,
        }),
        h('path', {
          d: 'M2.5 6.5h8.1a1.9 1.9 0 0 1 1.9 1.9v1.2a1.9 1.9 0 0 1-1.9 1.9H2.5',
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.35,
          strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
        h('circle', { cx: 11.2, cy: 9, r: 1.1, fill: 'currentColor' }),
      );
    }

    const CSS = `
.dsh-account-balance-anchor {
  display: inline-flex;
  min-width: 0;
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
}
.dsh-account-balance-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  max-width: 100%;
  margin: 0;
  padding: 1px 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, currentColor));
  font: inherit;
  font-variant-numeric: tabular-nums;
  line-height: inherit;
  white-space: nowrap;
  appearance: none;
  -webkit-appearance: none;
}
.dsh-account-balance-pill:not(.dsh-account-balance-pill--static) {
  cursor: pointer;
}
.dsh-account-balance-pill:not(.dsh-account-balance-pill--static):hover {
  background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
  color: var(--dsw-alias-label-secondary, currentColor);
}
.dsh-account-balance-pill:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}
.dsh-account-balance-icon {
  width: 14px;
  height: 14px;
  flex: none;
}
.dsh-account-balance-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-account-balance-value {
  margin-left: -1px;
}
.dsh-account-balance-pill[data-phase="failed"] {
  color: var(--dsw-alias-state-warn-primary, currentColor);
}
.dsh-account-balance-pill[aria-busy="true"] {
  animation: dsh-account-balance-wait 0.9s ease-in-out infinite;
}
@keyframes dsh-account-balance-wait {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-account-balance-pill[aria-busy="true"] {
    animation: none;
    opacity: 0.65;
  }
}
.dsh-account-balance-tooltip {
  position: fixed;
  z-index: 1100;
  width: max-content;
  max-width: min(50vw, calc(100vw - 24px));
  box-sizing: border-box;
  padding: 3px 7px;
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-tooltip-bg, var(--dsw-alias-bg-overlay, Canvas));
  color: var(--dsw-alias-tooltip-label, var(--dsw-alias-label-primary, CanvasText));
  font-size: 13px;
  line-height: 20px;
  white-space: pre-line;
  overflow-wrap: break-word;
  pointer-events: none;
  transform: translate(-50%, -100%);
  animation: dsh-account-balance-tooltip-in 150ms ease-out;
}
@keyframes dsh-account-balance-tooltip-in {
  from { opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-account-balance-tooltip {
    animation: none;
  }
}
`;

    function BalanceTooltip({ id, text, anchorRef }) {
      const [position, setPosition] = React.useState(null);
      React.useLayoutEffect(() => {
        const update = () => {
          const anchor = anchorRef.current;
          if (!anchor) return;
          const rect = anchor.getBoundingClientRect();
          setPosition({ left: rect.left + rect.width / 2, top: rect.top - 6 });
        };
        update();
        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, true);
        return () => {
          window.removeEventListener('resize', update);
          window.removeEventListener('scroll', update, true);
        };
      }, [anchorRef]);

      if (position === null) return null;
      return ReactDOM.createPortal(
        h('div', {
          id,
          role: 'tooltip',
          className: 'dsh-account-balance-tooltip',
          style: { left: position.left, top: position.top },
        }, text),
        document.body,
      );
    }

    function AccountBalanceBadge({ store, t }) {
      const state = React.useSyncExternalStore(store.subscribe, store.getState, store.getState);
      const view = buildView(state, t);
      const [tooltipOpen, setTooltipOpen] = React.useState(false);
      const triggerRef = React.useRef(null);
      const tooltipId = React.useId();

      React.useEffect(() => {
        if (!tooltipOpen) return undefined;
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return;
          setTooltipOpen(false);
          const trigger = triggerRef.current;
          if (trigger && typeof trigger.focus === 'function') trigger.focus();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
      }, [tooltipOpen]);

      const showTooltip = () => setTooltipOpen(true);
      const hideTooltip = () => setTooltipOpen(false);
      const interactive = view.interactive;
      const shared = {
        ref: triggerRef,
        className: 'dsh-account-balance-pill' + (interactive ? '' : ' dsh-account-balance-pill--static'),
        'data-account-balance': '',
        'data-phase': view.phase,
        'aria-label': view.ariaLabel,
        'aria-busy': state.refreshing ? 'true' : undefined,
        'aria-describedby': tooltipOpen ? tooltipId : undefined,
        onMouseEnter: showTooltip,
        onMouseLeave: hideTooltip,
        onFocus: showTooltip,
        onBlur: hideTooltip,
      };
      const trigger = interactive
        ? h('button', {
          ...shared,
          type: 'button',
          onClick: () => { void store.refresh(true); },
        },
        h(WalletIcon),
        h('span', { className: 'dsh-account-balance-label' }, t('balance')),
        h('span', { className: 'dsh-account-balance-value' }, view.value))
        : h('span', {
          ...shared,
          role: 'status',
          tabIndex: 0,
        },
        h(WalletIcon),
        h('span', { className: 'dsh-account-balance-label' }, t('balance')),
        h('span', { className: 'dsh-account-balance-value' }, view.value));

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style', dangerouslySetInnerHTML: { __html: CSS } }),
        h(
          'span',
          { className: 'dsh-account-balance-anchor' },
          trigger,
        ),
        tooltipOpen
          ? h(BalanceTooltip, { key: 'tooltip', id: tooltipId, text: view.title, anchorRef: triggerRef })
          : null,
      );
    }

    const inject = ['slots', 'locale', 'remote', 'remote.account', 'remoteAccess', 'accountUi'];

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register(NS, strings),
        'account-balance: locale',
      );

      ctx.remoteAccess.whenAccess('account/watch', () => {
        const store = createStore(ctx);
        const stopStore = store.start();
        const stopSlot = ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'account-balance',
          order: -1,
          locale: NS,
          inject: () => ({ store }),
        }, AccountBalanceBadge));
        return () => {
          if (typeof stopSlot === 'function') stopSlot();
          if (typeof stopStore === 'function') stopStore();
        };
      });
    }

    const plugin = { inject, apply };
    // Used by the workspace's local formatter tests; the module loader ignores extra fields.
    plugin.__test = { formatBalance, formatWallets, hasPositiveBalance, buildView };
    return plugin;
  },
});
