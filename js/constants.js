(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  var CATEGORIES = [
    { id: 'food', label: '餐飲美食', short: '餐飲', color: '#C97D60', softBg: '#F6EAE4', icon: 'utensils' },
    { id: 'transport', label: '交通移動', short: '交通', color: '#68839E', softBg: '#E7EEF4', icon: 'train' },
    { id: 'lodging', label: '住宿飯店', short: '住宿', color: '#9D8468', softBg: '#F1ECE5', icon: 'bed' },
    { id: 'shopping', label: '購物伴手禮', short: '購物', color: '#B87D8B', softBg: '#F4EAEF', icon: 'bag' },
    { id: 'entertainment', label: '景點娛樂', short: '景點', color: '#7B9B7E', softBg: '#E9F1EA', icon: 'ticket' },
    { id: 'other', label: '票券與其他', short: '其他', color: '#8F9591', softBg: '#ECEEEB', icon: 'tag' }
  ];

  var CATEGORY_MAP = {};
  CATEGORIES.forEach(function (c) {
    CATEGORY_MAP[c.id] = c;
  });

  var DEFAULT_CURRENCIES = {
    TWD: { code: 'TWD', symbol: 'NT$', name: '新台幣', cashRate: 1, cardRate: 1, decimals: 0 },
    JPY: { code: 'JPY', symbol: '¥', name: '日圓', cashRate: 0.212, cardRate: 0.215, decimals: 0 },
    KRW: { code: 'KRW', symbol: '₩', name: '韓元', cashRate: 0.0235, cardRate: 0.024, decimals: 0 },
    USD: { code: 'USD', symbol: '$', name: '美元', cashRate: 32.2, cardRate: 32.5, decimals: 2 },
    EUR: { code: 'EUR', symbol: '€', name: '歐元', cashRate: 34.5, cardRate: 34.8, decimals: 2 },
    THB: { code: 'THB', symbol: '฿', name: '泰銖', cashRate: 0.94, cardRate: 0.96, decimals: 0 },
    HKD: { code: 'HKD', symbol: 'HK$', name: '港幣', cashRate: 4.12, cardRate: 4.16, decimals: 1 },
    SGD: { code: 'SGD', symbol: 'S$', name: '新幣', cashRate: 24.0, cardRate: 24.2, decimals: 2 },
    GBP: { code: 'GBP', symbol: '£', name: '英鎊', cashRate: 40.8, cardRate: 41.2, decimals: 2 }
  };

  var EXTRA_CURRENCIES = {
    VND: { code: 'VND', symbol: '₫', name: '越南盾', cashRate: 0.00128, cardRate: 0.0013, decimals: 0 },
    AUD: { code: 'AUD', symbol: 'A$', name: '澳幣', cashRate: 21.0, cardRate: 21.2, decimals: 2 },
    CAD: { code: 'CAD', symbol: 'C$', name: '加幣', cashRate: 23.2, cardRate: 23.4, decimals: 2 },
    CNY: { code: 'CNY', symbol: 'CN¥', name: '人民幣', cashRate: 4.45, cardRate: 4.48, decimals: 2 },
    MYR: { code: 'MYR', symbol: 'RM', name: '馬來西亞令吉', cashRate: 7.25, cardRate: 7.32, decimals: 2 },
    CHF: { code: 'CHF', symbol: 'CHF ', name: '瑞士法郎', cashRate: 36.4, cardRate: 36.8, decimals: 2 },
    NZD: { code: 'NZD', symbol: 'NZ$', name: '紐幣', cashRate: 19.2, cardRate: 19.4, decimals: 2 },
    PHP: { code: 'PHP', symbol: '₱', name: '菲律賓披索', cashRate: 0.55, cardRate: 0.56, decimals: 0 }
  };

  var MEMBER_COLORS = [
    '#5C7C6B',
    '#C97D60',
    '#68839E',
    '#B87D8B',
    '#9D8468',
    '#7E8C69',
    '#8B7AA8',
    '#C88A3B'
  ];

  var CARD_COLORS = [
    '#5C7C6B',
    '#68839E',
    '#9D8468',
    '#B87D8B',
    '#5E6D7E',
    '#7D6B5D'
  ];

  var TRIP_THEMES = [
    {
      id: 'matcha',
      name: '抹茶灰綠',
      jpName: '抹茶鼠',
      accent: '#5C7C6B',
      hover: '#4B6858',
      soft: '#E9F0EC',
      border: '#C8D9CF',
      shadow: 'rgba(92, 124, 107, 0.28)'
    },
    {
      id: 'indigo',
      name: '霧海藍灰',
      jpName: '納戸鼠',
      accent: '#5A738C',
      hover: '#485E75',
      soft: '#E8EFF5',
      border: '#C5D5E4',
      shadow: 'rgba(90, 115, 140, 0.28)'
    },
    {
      id: 'greige',
      name: '枯山水灰褐',
      jpName: '利休鼠',
      accent: '#7D756A',
      hover: '#665F55',
      soft: '#EFECE7',
      border: '#D8D1C7',
      shadow: 'rgba(125, 117, 106, 0.26)'
    },
    {
      id: 'sakura',
      name: '櫻吹雪灰粉',
      jpName: '灰桜',
      accent: '#A3747F',
      hover: '#8B5E69',
      soft: '#F4EAED',
      border: '#DFC8CE',
      shadow: 'rgba(163, 116, 127, 0.28)'
    },
    {
      id: 'terracotta',
      name: '赤陶灰橘',
      jpName: '柿渋灰',
      accent: '#B0745C',
      hover: '#965E48',
      soft: '#F6ECE7',
      border: '#E3CBC0',
      shadow: 'rgba(176, 116, 92, 0.28)'
    },
    {
      id: 'wisteria',
      name: '藤花灰紫',
      jpName: '藤鼠',
      accent: '#79708F',
      hover: '#635B78',
      soft: '#EEEBF4',
      border: '#D2CBE0',
      shadow: 'rgba(121, 112, 143, 0.28)'
    },
    {
      id: 'slate',
      name: '墨影青灰',
      jpName: '藍墨茶',
      accent: '#556168',
      hover: '#414B51',
      soft: '#EAEEEF',
      border: '#C8D1D5',
      shadow: 'rgba(85, 97, 104, 0.26)'
    }
  ];

  var THEME_MAP = {};
  TRIP_THEMES.forEach(function (t) {
    THEME_MAP[t.id] = t;
  });

  function getTheme(id) {
    return THEME_MAP[id] || THEME_MAP.matcha;
  }

  var SPLIT_TYPES = {
    equal_all: { id: 'equal_all', label: '全員平分' },
    equal_selected: { id: 'equal_selected', label: '指定平分' },
    full_behalf: { id: 'full_behalf', label: '單人代墊' },
    custom: { id: 'custom', label: '自訂金額' }
  };

  function getCategory(id) {
    return CATEGORY_MAP[id] || CATEGORY_MAP.other;
  }

  TabiNote.constants = {
    CATEGORIES: CATEGORIES,
    CATEGORY_MAP: CATEGORY_MAP,
    DEFAULT_CURRENCIES: DEFAULT_CURRENCIES,
    EXTRA_CURRENCIES: EXTRA_CURRENCIES,
    MEMBER_COLORS: MEMBER_COLORS,
    CARD_COLORS: CARD_COLORS,
    TRIP_THEMES: TRIP_THEMES,
    THEME_MAP: THEME_MAP,
    SPLIT_TYPES: SPLIT_TYPES,
    getCategory: getCategory,
    getTheme: getTheme
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
