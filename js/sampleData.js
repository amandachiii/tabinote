(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function todayIso() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function addDaysIso(isoDate, delta) {
    var d = new Date(isoDate + 'T00:00:00');
    d.setDate(d.getDate() + delta);
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function createEmptyState(mode, themeColor) {
    var isSolo = mode === 'solo';
    var baseCurrencies = deepClone(TabiNote.constants.DEFAULT_CURRENCIES);
    var start = todayIso();
    var end = addDaysIso(start, 4);

    return {
      cloud: {
        tripId: null,
        shareCode: null
      },
      trip: {
        name: isSolo ? '我的獨旅小旅行' : '我的新旅程',
        mode: isSolo ? 'solo' : 'group',
        themeColor: themeColor || 'matcha',
        startDate: start,
        endDate: end,
        homeCurrency: 'TWD',
        currencies: baseCurrencies
      },
      members: isSolo
        ? [{ id: 'm1', name: '我', color: '#5C7C6B' }]
        : [
            { id: 'm1', name: '我', color: '#5C7C6B' },
            { id: 'm2', name: '旅伴 A', color: '#C97D60' }
          ],
      paymentMethods: [
        { id: 'pm_cash', type: 'cash', name: '現金', color: '#9D8468' },
        { id: 'pm_epay', type: 'epay', name: '行動支付 / 交通卡', color: '#68839E' },
        {
          id: 'pm_card_1',
          type: 'card',
          name: '旅外回饋卡',
          color: '#5C7C6B',
          ownerId: 'm1',
          domesticRate: 1.0,
          overseasRate: 3.0,
          fxFeeRate: 1.5,
          rewardCap: 500,
          bonusRules: [
            {
              id: 'br_default_1',
              label: '日圓消費加碼',
              category: 'all',
              currency: 'JPY',
              extraRate: 2.0
            }
          ]
        }
      ],
      expenses: [],
      settledTransfers: {}
    };
  }

  /**
   * 內建「東京秋末 5 日小旅行」旅伴分帳範例（4 人，信用卡各自歸屬不同持卡人）
   */
  function createSampleState() {
    var baseCurrencies = deepClone(TabiNote.constants.DEFAULT_CURRENCIES);
    baseCurrencies.JPY.cashRate = 0.212;
    baseCurrencies.JPY.cardRate = 0.215;

    return {
      cloud: {
        tripId: null,
        shareCode: null
      },
      trip: {
        name: '東京秋末 5 日小旅行',
        mode: 'group',
        themeColor: 'matcha',
        startDate: '2026-12-02',
        endDate: '2026-12-06',
        homeCurrency: 'TWD',
        currencies: baseCurrencies
      },
      members: [
        { id: 'm1', name: '小琪', color: '#5C7C6B' },
        { id: 'm2', name: '阿傑', color: '#C97D60' },
        { id: 'm3', name: '昀昀', color: '#68839E' },
        { id: 'm4', name: '大明', color: '#B87D8B' }
      ],
      paymentMethods: [
        { id: 'pm_cash', type: 'cash', name: '現金', color: '#9D8468' },
        { id: 'pm_epay', type: 'epay', name: 'Suica / PayPay', color: '#68839E' },
        {
          id: 'pm_card_j',
          type: 'card',
          name: '旅日極享卡',
          color: '#5C7C6B',
          ownerId: 'm1',
          domesticRate: 1.0,
          overseasRate: 3.0,
          fxFeeRate: 1.5,
          rewardCap: 850,
          bonusRules: [
            {
              id: 'br_jpy',
              label: '日圓海外加碼',
              category: 'all',
              currency: 'JPY',
              extraRate: 2.0
            },
            {
              id: 'br_food',
              label: '餐飲通路加碼',
              category: 'food',
              currency: 'all',
              extraRate: 1.5
            }
          ]
        },
        {
          id: 'pm_card_kuma',
          type: 'card',
          name: '免手續費熊本卡',
          color: '#68839E',
          ownerId: 'm2',
          domesticRate: 1.0,
          overseasRate: 2.0,
          fxFeeRate: 0.0,
          rewardCap: 500,
          bonusRules: [
            {
              id: 'br_shop',
              label: '日圓購物加碼',
              category: 'shopping',
              currency: 'JPY',
              extraRate: 3.0
            }
          ]
        }
      ],
      expenses: [
        {
          id: 'exp_01',
          date: '2026-12-02',
          title: '桃園機場接送包車',
          category: 'transport',
          autoCategorized: true,
          amount: 1600,
          currency: 'TWD',
          exchangeRate: 1,
          payerId: 'm1',
          paymentMethodId: 'pm_card_j',
          splitType: 'equal_all',
          shares: { m1: 400, m2: 400, m3: 400, m4: 400 },
          note: '早班機一起叫車',
          createdAt: '2026-12-02T06:30:00Z'
        },
        {
          id: 'exp_02',
          date: '2026-12-02',
          title: '成田特快 N\'EX 來回車票',
          category: 'transport',
          autoCategorized: true,
          amount: 20000,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm2',
          paymentMethodId: 'pm_card_kuma',
          splitType: 'equal_all',
          shares: { m1: 5000, m2: 5000, m3: 5000, m4: 5000 },
          note: '4 張套票合刷',
          createdAt: '2026-12-02T14:20:00Z'
        },
        {
          id: 'exp_03',
          date: '2026-12-02',
          title: '新宿格拉斯麗飯店 4 晚住宿',
          category: 'lodging',
          autoCategorized: true,
          amount: 96000,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_card_j',
          splitType: 'equal_all',
          shares: { m1: 24000, m2: 24000, m3: 24000, m4: 24000 },
          note: '兩間雙人房現場刷卡結清',
          createdAt: '2026-12-02T16:10:00Z'
        },
        {
          id: 'exp_04',
          date: '2026-12-02',
          title: '一蘭拉麵 新宿中央東口店',
          category: 'food',
          autoCategorized: true,
          amount: 5800,
          currency: 'JPY',
          exchangeRate: 0.212,
          payerId: 'm3',
          paymentMethodId: 'pm_cash',
          splitType: 'equal_all',
          shares: { m1: 1450, m2: 1450, m3: 1450, m4: 1450 },
          note: '食券機投現鈔',
          createdAt: '2026-12-02T20:15:00Z'
        },
        {
          id: 'exp_05',
          date: '2026-12-03',
          title: '築地市場海鮮丼與玉子燒',
          category: 'food',
          autoCategorized: true,
          amount: 11200,
          currency: 'JPY',
          exchangeRate: 0.212,
          payerId: 'm4',
          paymentMethodId: 'pm_cash',
          splitType: 'equal_all',
          shares: { m1: 2800, m2: 2800, m3: 2800, m4: 2800 },
          note: '市場現金攤位合付',
          createdAt: '2026-12-03T10:30:00Z'
        },
        {
          id: 'exp_06',
          date: '2026-12-03',
          title: 'SHIBUYA SKY 展望台門票',
          category: 'entertainment',
          autoCategorized: true,
          amount: 10000,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm2',
          paymentMethodId: 'pm_card_kuma',
          splitType: 'equal_all',
          shares: { m1: 2500, m2: 2500, m3: 2500, m4: 2500 },
          note: '預約黃昏場次',
          createdAt: '2026-12-03T16:40:00Z'
        },
        {
          id: 'exp_07',
          date: '2026-12-03',
          title: 'Blue Bottle 青山咖啡廳',
          category: 'food',
          autoCategorized: true,
          amount: 2100,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_epay',
          splitType: 'equal_selected',
          shares: { m1: 1050, m3: 1050 },
          note: '小琪和昀昀喝下午茶',
          createdAt: '2026-12-03T14:50:00Z'
        },
        {
          id: 'exp_08',
          date: '2026-12-04',
          title: '松本清藥妝合刷免稅',
          category: 'shopping',
          autoCategorized: true,
          amount: 24500,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm2',
          paymentMethodId: 'pm_card_kuma',
          splitType: 'custom',
          shares: { m1: 6800, m2: 4200, m3: 9500, m4: 4000 },
          note: '湊免稅一起結帳，各算各的金額',
          createdAt: '2026-12-04T15:10:00Z'
        },
        {
          id: 'exp_09',
          date: '2026-12-04',
          title: '敘敘苑燒肉 晴空塔景觀店',
          category: 'food',
          autoCategorized: true,
          amount: 32000,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_card_j',
          splitType: 'equal_all',
          shares: { m1: 8000, m2: 8000, m3: 8000, m4: 8000 },
          note: '慶祝旅程大餐',
          createdAt: '2026-12-04T19:30:00Z'
        },
        {
          id: 'exp_10',
          date: '2026-12-05',
          title: '代墊大明買球鞋（原宿）',
          category: 'shopping',
          autoCategorized: true,
          amount: 15800,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_card_j',
          splitType: 'full_behalf',
          shares: { m4: 15800 },
          note: '大明卡片剛好刷不過，先幫他刷',
          createdAt: '2026-12-05T13:25:00Z'
        },
        {
          id: 'exp_11',
          date: '2026-12-05',
          title: '日本 5 日 eSIM 網卡合購',
          category: 'other',
          autoCategorized: true,
          amount: 1400,
          currency: 'TWD',
          exchangeRate: 1,
          payerId: 'm4',
          paymentMethodId: 'pm_cash',
          splitType: 'equal_all',
          shares: { m1: 350, m2: 350, m3: 350, m4: 350 },
          note: '每人一張',
          createdAt: '2026-12-05T08:00:00Z'
        },
        {
          id: 'exp_12',
          date: '2026-12-06',
          title: '成田機場伴手禮 Tokyo Banana',
          category: 'shopping',
          autoCategorized: true,
          amount: 8400,
          currency: 'JPY',
          exchangeRate: 0.212,
          payerId: 'm3',
          paymentMethodId: 'pm_cash',
          splitType: 'equal_selected',
          shares: { m2: 2800, m3: 2800, m4: 2800 },
          note: '把剩下的日幣零錢花完',
          createdAt: '2026-12-06T12:15:00Z'
        }
      ],
      settledTransfers: {}
    };
  }

  /**
   * 內建「京都冬日 4 日獨旅」範例（獨旅記帳模式）
   */
  function createSoloSampleState() {
    var baseCurrencies = deepClone(TabiNote.constants.DEFAULT_CURRENCIES);
    baseCurrencies.JPY.cashRate = 0.212;
    baseCurrencies.JPY.cardRate = 0.215;

    return {
      cloud: {
        tripId: null,
        shareCode: null
      },
      trip: {
        name: '京都冬日 4 日獨旅',
        mode: 'solo',
        themeColor: 'indigo',
        startDate: '2026-12-03',
        endDate: '2026-12-06',
        homeCurrency: 'TWD',
        currencies: baseCurrencies
      },
      members: [
        { id: 'm1', name: '我', color: '#5C7C6B' }
      ],
      paymentMethods: [
        { id: 'pm_cash', type: 'cash', name: '現金', color: '#9D8468' },
        { id: 'pm_epay', type: 'epay', name: 'ICOCA 交通卡', color: '#68839E' },
        {
          id: 'pm_card_solo1',
          type: 'card',
          name: '旅日極享卡',
          color: '#5C7C6B',
          ownerId: 'm1',
          domesticRate: 1.0,
          overseasRate: 3.0,
          fxFeeRate: 1.5,
          rewardCap: 600,
          bonusRules: [
            { id: 'br_s1', label: '日圓消費加碼', category: 'all', currency: 'JPY', extraRate: 2.0 },
            { id: 'br_s2', label: '餐飲加碼', category: 'food', currency: 'all', extraRate: 1.5 }
          ]
        },
        {
          id: 'pm_card_solo2',
          type: 'card',
          name: '免手續費熊本卡',
          color: '#68839E',
          ownerId: 'm1',
          domesticRate: 1.0,
          overseasRate: 2.0,
          fxFeeRate: 0.0,
          rewardCap: 400,
          bonusRules: [
            { id: 'br_s3', label: '日圓購物加碼', category: 'shopping', currency: 'JPY', extraRate: 3.0 }
          ]
        }
      ],
      expenses: [
        {
          id: 'solo_01',
          date: '2026-12-03',
          title: 'HARUKA 關西機場特快車票',
          category: 'transport',
          autoCategorized: true,
          amount: 2200,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_card_solo1',
          splitType: 'equal_all',
          shares: { m1: 2200 },
          note: '直達京都車站',
          createdAt: '2026-12-03T11:20:00Z'
        },
        {
          id: 'solo_02',
          date: '2026-12-03',
          title: '烏丸四條商旅 3 晚住宿',
          category: 'lodging',
          autoCategorized: true,
          amount: 39000,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_card_solo1',
          splitType: 'equal_all',
          shares: { m1: 39000 },
          note: '單人房含早餐',
          createdAt: '2026-12-03T15:00:00Z'
        },
        {
          id: 'solo_03',
          date: '2026-12-04',
          title: '清水寺參拜門票與御守',
          category: 'entertainment',
          autoCategorized: true,
          amount: 1500,
          currency: 'JPY',
          exchangeRate: 0.212,
          payerId: 'm1',
          paymentMethodId: 'pm_cash',
          splitType: 'equal_all',
          shares: { m1: 1500 },
          note: '清晨避開人潮',
          createdAt: '2026-12-04T08:15:00Z'
        },
        {
          id: 'solo_04',
          date: '2026-12-04',
          title: '祇園抹茶聖代與焙茶拿鐵',
          category: 'food',
          autoCategorized: true,
          amount: 1950,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_card_solo1',
          splitType: 'equal_all',
          shares: { m1: 1950 },
          note: '靠窗座位超安靜',
          createdAt: '2026-12-04T14:30:00Z'
        },
        {
          id: 'solo_05',
          date: '2026-12-05',
          title: '嵐山小火車與咖啡廳午餐',
          category: 'food',
          autoCategorized: true,
          amount: 3400,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_epay',
          splitType: 'equal_all',
          shares: { m1: 3400 },
          note: '刷 ICOCA 很順手',
          createdAt: '2026-12-05T12:10:00Z'
        },
        {
          id: 'solo_06',
          date: '2026-12-05',
          title: '京都高島屋藥妝與文具伴手禮',
          category: 'shopping',
          autoCategorized: true,
          amount: 14800,
          currency: 'JPY',
          exchangeRate: 0.215,
          payerId: 'm1',
          paymentMethodId: 'pm_card_solo2',
          splitType: 'equal_all',
          shares: { m1: 14800 },
          note: '免稅退稅完成',
          createdAt: '2026-12-05T18:40:00Z'
        },
        {
          id: 'solo_07',
          date: '2026-12-06',
          title: '日本 4 日 eSIM 與旅平險',
          category: 'other',
          autoCategorized: true,
          amount: 680,
          currency: 'TWD',
          exchangeRate: 1,
          payerId: 'm1',
          paymentMethodId: 'pm_card_solo2',
          splitType: 'equal_all',
          shares: { m1: 680 },
          note: '行前線上投保',
          createdAt: '2026-12-06T07:00:00Z'
        }
      ],
      settledTransfers: {}
    };
  }

  TabiNote.sampleData = {
    createEmptyState: createEmptyState,
    createSampleState: createSampleState,
    createSoloSampleState: createSoloSampleState
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
