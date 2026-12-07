(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function roundMoney(value, decimals) {
    var d = typeof decimals === 'number' ? decimals : 0;
    var factor = Math.pow(10, d);
    return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
  }

  function getCurrencyMeta(currencies, code) {
    var fallback = (TabiNote.constants && TabiNote.constants.DEFAULT_CURRENCIES) || {};
    return (currencies && currencies[code]) || fallback[code] || {
      code: code || 'TWD',
      symbol: (code || 'TWD') + ' ',
      name: code || 'TWD',
      cashRate: 1,
      cardRate: 1,
      decimals: 2
    };
  }

  /**
   * 依付款方式取得對應的鎖定匯率：
   * - 本幣一律回傳 1
   * - 現金 (cash) 使用 cashRate（出國前換匯鎖定匯率）
   * - 信用卡 (card) / 行動支付 (epay) 使用 cardRate
   */
  function getDefaultRate(currencies, currencyCode, paymentType, homeCurrency) {
    if (!currencyCode || currencyCode === homeCurrency) {
      return 1;
    }
    var meta = getCurrencyMeta(currencies, currencyCode);
    var rate = paymentType === 'cash' ? meta.cashRate : meta.cardRate;
    if (!(Number(rate) > 0)) {
      rate = meta.cashRate || meta.cardRate || 1;
    }
    return Number(rate);
  }

  /**
   * 將原幣金額依匯率換算為本幣（預設四捨五入至整數台幣或 2 位小數）
   */
  function convertToHome(amount, exchangeRate, homeCurrency, currencies) {
    var meta = getCurrencyMeta(currencies, homeCurrency);
    var decimals = typeof meta.decimals === 'number' ? meta.decimals : 0;
    var raw = Number(amount || 0) * Number(exchangeRate || 1);
    return roundMoney(raw, decimals);
  }

  function formatNumber(num, maxDecimals) {
    var n = Number(num || 0);
    if (!isFinite(n)) n = 0;
    var decimals = typeof maxDecimals === 'number' ? maxDecimals : (Math.abs(n % 1) > 0.001 ? 2 : 0);
    try {
      return n.toLocaleString('zh-TW', {
        minimumFractionDigits: decimals > 0 && Math.abs(n % 1) > 0.001 ? Math.min(decimals, 2) : 0,
        maximumFractionDigits: decimals
      });
    } catch (_) {
      return n.toFixed(decimals);
    }
  }

  function formatMoney(amount, currencyCode, currencies, options) {
    var opts = options || {};
    var meta = getCurrencyMeta(currencies, currencyCode);
    var num = Number(amount || 0);
    var sign = num < 0 ? '-' : (opts.showSign && num > 0 ? '+' : '');
    var absVal = Math.abs(num);
    var maxDec = typeof opts.decimals === 'number'
      ? opts.decimals
      : (typeof meta.decimals === 'number' ? meta.decimals : 0);
    return sign + meta.symbol + formatNumber(absVal, maxDec);
  }

  /**
   * 依匯率大小決定適當小數位精度（例如 VND/KRW 需 5~6 位小數，JPY 需 4 位，USD 需 3 位）
   */
  function roundExchangeRate(rate) {
    var r = Number(rate);
    if (!(r > 0) || !isFinite(r)) return 1;
    if (r < 0.01) return roundMoney(r, 6);
    if (r < 0.1) return roundMoney(r, 5);
    if (r < 10) return roundMoney(r, 4);
    return roundMoney(r, 3);
  }

  /**
   * 將 API 回傳的 `1 homeCurrency = X foreign` 對照表轉換為 `1 foreign = ? homeCurrency`
   * @param {Object<string, number>} ratesFromHome
   * @param {string} homeCurrency
   * @param {string[]} targetCodes
   */
  function invertRatesToHome(ratesFromHome, homeCurrency, targetCodes) {
    var out = {};
    var codes = targetCodes || Object.keys(ratesFromHome || {});
    codes.forEach(function (code) {
      var upper = String(code || '').toUpperCase();
      if (!upper) return;
      if (upper === homeCurrency) {
        out[upper] = 1;
        return;
      }
      var raw = ratesFromHome[upper] !== undefined
        ? ratesFromHome[upper]
        : ratesFromHome[upper.toLowerCase()];
      var num = Number(raw);
      if (num > 0 && isFinite(num)) {
        out[upper] = roundExchangeRate(1 / num);
      }
    });
    return out;
  }

  /**
   * 將即時匯率套用到旅程 currencies 物件
   * @param {Object} currencies
   * @param {Object<string, number>} liveRatesToHome
   * @param {string} homeCurrency
   * @param {{ keepLockedCashRate?: boolean }} [opts]
   */
  function applyLiveRates(currencies, liveRatesToHome, homeCurrency, opts) {
    var options = opts || {};
    var keepCash = Boolean(options.keepLockedCashRate);
    var updated = JSON.parse(JSON.stringify(currencies || {}));
    var updatedCount = 0;

    Object.keys(updated).forEach(function (code) {
      if (code === homeCurrency) {
        updated[code].cashRate = 1;
        updated[code].cardRate = 1;
        return;
      }
      var r = liveRatesToHome && liveRatesToHome[code];
      if (r > 0 && isFinite(r)) {
        updated[code].cardRate = r;
        if (!keepCash) {
          updated[code].cashRate = r;
        }
        updatedCount += 1;
      }
    });

    return {
      currencies: updated,
      updatedCount: updatedCount
    };
  }

  /**
   * 透過免費免金鑰、支援 CORS 的公開匯率 API 抓取最新即時匯率（含雙備援）
   * @param {string} homeCurrency
   * @param {string[]} targetCodes
   * @returns {Promise<{ rates: Object<string, number>, provider: string, fetchedAt: string }>}
   */
  function fetchLiveRates(homeCurrency, targetCodes) {
    var base = String(homeCurrency || 'TWD').toUpperCase();
    var lower = base.toLowerCase();

    if (typeof fetch !== 'function') {
      return Promise.reject(new Error('目前環境不支援網路抓取匯率'));
    }

    function fetchWithTimeout(url, ms) {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var timer = setTimeout(function () {
          if (!settled) {
            settled = true;
            reject(new Error('匯率伺服器連線逾時'));
          }
        }, ms || 7000);

        fetch(url, { mode: 'cors' })
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function (json) {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(json);
            }
          })
          .catch(function (err) {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(err);
            }
          });
      });
    }

    // 主要來源：ExchangeRate-API Open Access
    return fetchWithTimeout('https://open.er-api.com/v6/latest/' + encodeURIComponent(base), 7000)
      .then(function (data) {
        if (!data || data.result !== 'success' || !data.rates) {
          throw new Error('主要匯率來源資料格式異常');
        }
        return {
          rates: invertRatesToHome(data.rates, base, targetCodes),
          provider: 'ExchangeRate-API',
          fetchedAt: new Date().toISOString()
        };
      })
      .catch(function () {
        // 備援來源：fawazahmed0 currency-api (jsDelivr CDN)
        return fetchWithTimeout(
          'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/' + encodeURIComponent(lower) + '.json',
          7000
        ).then(function (data) {
          var table = data && data[lower];
          if (!table) throw new Error('備援匯率來源資料格式異常');
          return {
            rates: invertRatesToHome(table, base, targetCodes),
            provider: 'Currency-API CDN',
            fetchedAt: new Date().toISOString()
          };
        });
      });
  }

  TabiNote.currency = {
    roundMoney: roundMoney,
    roundExchangeRate: roundExchangeRate,
    getCurrencyMeta: getCurrencyMeta,
    getDefaultRate: getDefaultRate,
    convertToHome: convertToHome,
    formatNumber: formatNumber,
    formatMoney: formatMoney,
    invertRatesToHome: invertRatesToHome,
    applyLiveRates: applyLiveRates,
    fetchLiveRates: fetchLiveRates
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
