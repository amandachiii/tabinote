(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});

  var CATEGORY_KEYWORDS = [
    {
      category: 'lodging',
      keywords: [
        '飯店', '酒店', '旅館', '民宿', '青旅', '溫泉', '訂房', '住宿', '退房', '房費', '商旅',
        'hotel', 'hostel', 'airbnb', 'agoda', 'booking', 'apa', 'dormy', 'toyoko', 'inn', 'resort', 'ryokan'
      ]
    },
    {
      category: 'transport',
      keywords: [
        '機票', '航空', '高鐵', '新幹線', '地鐵', '捷運', '電車', '公車', '巴士', '計程車', '包車',
        '租車', '加油', '停車', '過路費', '船票', '渡輪', '機場快線', '特快', '車票', '交通', '儲值', '西瓜卡', '悠遊卡',
        'suica', 'pasmo', 'icoca', 'jr', 'nex', "n'ex", 'skyliner', 'haruka', 'uber', 'grab', 'taxi', 'metro', 'bus', 'train', 'flight', 'mrt', 'shinkansen'
      ]
    },
    {
      category: 'entertainment',
      keywords: [
        '門票', '樂園', '迪士尼', '環球影城', '水族館', '動物園', '美術館', '博物館', '展望台', '晴空塔',
        '東京鐵塔', '纜車', '遊船', '體驗', '和服', '按摩', 'spa', '演唱會', '展覽', '滑雪', '潛水', '行程', '一日遊',
        'disney', 'usj', 'klook', 'kkday', 'teamlab', 'skytree', 'tower', 'shibuya sky', 'museum', 'ticket', 'park', 'aquarium'
      ]
    },
    {
      category: 'shopping',
      keywords: [
        '藥妝', '伴手禮', '手信', '土產', '免稅', '唐吉訶德', '驚安', '百貨', '衣服', '鞋子', '包包', '家電',
        '文具', '扭蛋', '公仔', '紀念品', '美妝', '零食', 'outlet', 'shopping', 'uniqlo', 'gu', 'muji', 'donki',
        'matsumoto', '松本清', '大國', 'bic camera', 'yodobashi', 'loft', 'hands', 'sephora', 'olive young', 'daiso', 'store', 'mall'
      ]
    },
    {
      category: 'food',
      keywords: [
        '拉麵', '壽司', '燒肉', '燒鳥', '居酒屋', '咖啡', '早餐', '午餐', '晚餐', '宵夜', '甜點', '蛋糕',
        '冰淇淋', '霜淇淋', '抹茶', '飲料', '手搖', '奶茶', '啤酒', '酒吧', '火鍋', '壽喜燒', '丼飯', '豬排',
        '烏龍麵', '蕎麥麵', '定食', '牛排', '漢堡', '披薩', '麵包', '飯糰', '便當', '超商', '便利商店', '市場', '夜市', '餐廳', '小吃', '水果', '章魚燒', '大阪燒', '文字燒',
        'ramen', 'sushi', 'izakaya', 'cafe', 'coffee', 'starbucks', 'blue bottle', 'lawson', '7-11', '7-eleven', 'familymart', 'mcdonald', 'ichiran', '一蘭', '敘敘苑', '築地', 'bar', 'dinner', 'lunch', 'breakfast', 'bakery', 'restaurant'
      ]
    },
    {
      category: 'other',
      keywords: [
        '網卡', 'sim', 'esim', 'wifi', '漫遊', '保險', '旅平險', '行李寄放', '置物櫃', 'locker', '洗衣', '小費', '換匯', '手續費', '簽證', '明信片', '郵票'
      ]
    }
  ];

  /**
   * 依品項名稱自動推斷消費類別
   * @param {string} title
   * @returns {{ category: string, matched: boolean, keyword: string|null }}
   */
  function autoCategorize(title) {
    var text = String(title || '').trim().toLowerCase();
    if (!text) {
      return { category: 'other', matched: false, keyword: null };
    }

    for (var i = 0; i < CATEGORY_KEYWORDS.length; i++) {
      var group = CATEGORY_KEYWORDS[i];
      for (var j = 0; j < group.keywords.length; j++) {
        var kw = group.keywords[j];
        if (text.indexOf(kw.toLowerCase()) !== -1) {
          return {
            category: group.category,
            matched: true,
            keyword: kw
          };
        }
      }
    }

    return { category: 'other', matched: false, keyword: null };
  }

  TabiNote.categorizer = {
    CATEGORY_KEYWORDS: CATEGORY_KEYWORDS,
    autoCategorize: autoCategorize
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
