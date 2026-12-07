// 自動化單元測試（以 macOS 內建 JavaScriptCore `jsc` 執行）
// 執行方式：/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/run_tests.js

load('js/config.js');
load('js/constants.js');
load('js/currency.js');
load('js/categorizer.js');
load('js/rewards.js');
load('js/settlement.js');
load('js/sampleData.js');
load('js/receiptAi.js');
load('js/supabaseClient.js');
load('js/storage.js');
load('js/views/analyticsView.js');

var passed = 0;
var failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed++;
    print('FAIL: ' + msg);
  } else {
    passed++;
  }
}

function assertEq(actual, expected, msg) {
  if (actual !== expected) {
    failed++;
    print('FAIL: ' + msg + ' | expected=' + JSON.stringify(expected) + ' actual=' + JSON.stringify(actual));
  } else {
    passed++;
  }
}

function assertApprox(actual, expected, eps, msg) {
  if (Math.abs(actual - expected) > eps) {
    failed++;
    print('FAIL: ' + msg + ' | expected≈' + expected + ' actual=' + actual);
  } else {
    passed++;
  }
}

// 1. 多幣別與雙軌匯率測試
(function testCurrency() {
  var cur = TabiNote.currency;
  var defs = TabiNote.constants.DEFAULT_CURRENCIES;

  assertEq(cur.getDefaultRate(defs, 'JPY', 'cash', 'TWD'), 0.212, 'JPY 現金匯率應取 cashRate');
  assertEq(cur.getDefaultRate(defs, 'JPY', 'card', 'TWD'), 0.215, 'JPY 刷卡匯率應取 cardRate');
  assertEq(cur.getDefaultRate(defs, 'TWD', 'cash', 'TWD'), 1, '本幣匯率永遠為 1');
  assertEq(cur.convertToHome(10000, 0.215, 'TWD', defs), 2150, '10000 JPY * 0.215 應換算為 2150 TWD');
  assertEq(cur.convertToHome(4800, 0.212, 'TWD', defs), 1018, '4800 JPY * 0.212 應四捨五入為 1018 TWD');
})();

// 2. 關鍵字自動分類測試
(function testCategorizer() {
  var cat = TabiNote.categorizer;
  assertEq(cat.autoCategorize('一蘭拉麵 新宿店').category, 'food', '拉麵應分類為 food');
  assertEq(cat.autoCategorize('成田特快 N\'EX').category, 'transport', 'N\'EX 應分類為 transport');
  assertEq(cat.autoCategorize('APA Hotel Shinjuku').category, 'lodging', 'Hotel 應分類為 lodging');
  assertEq(cat.autoCategorize('澀谷松本清藥妝').category, 'shopping', '藥妝應分類為 shopping');
  assertEq(cat.autoCategorize('SHIBUYA SKY 展望台門票').category, 'entertainment', '門票應分類為 entertainment');
  assertEq(cat.autoCategorize('日本 eSIM 5日網卡').category, 'other', '網卡應分類為 other');
  var fallback = cat.autoCategorize('神祕未知項目');
  assertEq(fallback.category, 'other', '無匹配關鍵字應 fallback 為 other');
  assertEq(fallback.matched, false, '無匹配時 matched 應為 false');
})();

// 3. 信用卡回饋、海外手續費、加碼規則與上限封頂測試
(function testRewards() {
  var rw = TabiNote.rewards;
  var defs = TabiNote.constants.DEFAULT_CURRENCIES;

  var card = {
    id: 'c1',
    type: 'card',
    name: '測試旅日卡',
    domesticRate: 1.0,
    overseasRate: 3.0,
    fxFeeRate: 1.5,
    rewardCap: 300,
    bonusRules: [
      { id: 'r1', label: '日圓加碼', category: 'all', currency: 'JPY', extraRate: 2.0 },
      { id: 'r2', label: '餐飲加碼', category: 'food', currency: 'all', extraRate: 1.5 }
    ]
  };

  // 國內一般消費：1% 回饋，0% 手續費
  var dom = rw.calculateExpenseReward(
    { amount: 2000, currency: 'TWD', exchangeRate: 1, category: 'transport' },
    card, 'TWD', defs, 0
  );
  assertEq(dom.totalRate, 1, '國內非餐飲應為 1%');
  assertEq(dom.actualReward, 20, '2000 TWD * 1% = 20');
  assertEq(dom.fxFee, 0, '國內交易免海外手續費');
  assertEq(dom.netReward, 20, '國內淨回饋應為 20');

  // 海外日圓餐飲消費：3% + 2% (JPY) + 1.5% (food) = 6.5%，手續費 1.5%，淨 5%
  var ovFood = rw.calculateExpenseReward(
    { amount: 20000, currency: 'JPY', exchangeRate: 0.2, category: 'food' },
    card, 'TWD', defs, 0
  );
  assertEq(ovFood.homeAmount, 4000, '20000 JPY * 0.2 = 4000 TWD');
  assertEq(ovFood.totalRate, 6.5, '日圓餐飲總回饋率應為 6.5%');
  assertEq(ovFood.actualReward, 260, '4000 * 6.5% = 260');
  assertEq(ovFood.fxFee, 60, '4000 * 1.5% = 60');
  assertEq(ovFood.netReward, 200, '淨回饋 260 - 60 = 200');

  // 跨多筆累計回饋上限封頂測試（上限 300：第 1 筆 260、第 2 筆原本 100 應封頂為 40、第 3 筆 0）
  var summary = rw.calculateCardSummaries(
    [
      { id: 'e1', date: '2026-12-01', amount: 20000, currency: 'JPY', exchangeRate: 0.2, category: 'food', paymentMethodId: 'c1' },
      { id: 'e2', date: '2026-12-02', amount: 10000, currency: 'JPY', exchangeRate: 0.2, category: 'shopping', paymentMethodId: 'c1' },
      { id: 'e3', date: '2026-12-03', amount: 10000, currency: 'JPY', exchangeRate: 0.2, category: 'shopping', paymentMethodId: 'c1' }
    ],
    [card],
    'TWD',
    defs
  );

  var cSum = summary.cards[0];
  assertEq(cSum.actualReward, 300, '跨筆總實際回饋應精準封頂於 300');
  assertEq(cSum.remainingCap, 0, '刷滿後剩餘上限應為 0');
  assertEq(cSum.capStatus, 'reached', '刷滿後狀態應為 reached');
  assertEq(summary.expenseRewardById.e2.actualReward, 40, '第 2 筆應僅獲得剩餘 40 回饋');
  assertEq(summary.expenseRewardById.e2.cappedOutAmount, 60, '第 2 筆超額 60 應正確記錄');
  assertEq(summary.expenseRewardById.e3.actualReward, 0, '第 3 筆應獲得 0 回饋');
})();

// 4. 分帳模式與尾差處理測試
(function testSplits() {
  var st = TabiNote.settlement;
  var members = ['m1', 'm2', 'm3'];

  // 100 元 3 人平分（整數精度）-> 總和必等於 100
  var eqShares = st.buildShares({ splitType: 'equal_all', totalAmount: 100, allMemberIds: members, decimals: 0 });
  var eqSum = eqShares.m1 + eqShares.m2 + eqShares.m3;
  assertEq(eqSum, 100, '100 元 3 人整數平分總和必須嚴格等於 100');

  // 指定 2 人平分
  var selShares = st.buildShares({ splitType: 'equal_selected', totalAmount: 500, allMemberIds: members, selectedIds: ['m1', 'm3'], decimals: 0 });
  assertEq(selShares.m1, 250, '指定平分 m1=250');
  assertEq(selShares.m3, 250, '指定平分 m3=250');
  assertEq(selShares.m2, undefined, '未選中的 m2 不應分攤');

  // 單人全額代墊
  var behalf = st.buildShares({ splitType: 'full_behalf', totalAmount: 15800, allMemberIds: members, behalfMemberId: 'm2', decimals: 0 });
  assertEq(behalf.m2, 15800, '單人代墊目標旅伴應負擔全額');

  // 自訂金額驗證
  var validCustom = st.validateCustomShares(1000, { m1: 350, m2: 650 }, 0);
  assertEq(validCustom.isValid, true, '350 + 650 = 1000 應驗證通過');
  var invalidCustom = st.validateCustomShares(1000, { m1: 350, m2: 600 }, 0);
  assertEq(invalidCustom.isValid, false, '350 + 600 != 1000 應驗證失敗');
  assertEq(invalidCustom.remaining, 50, '未分配餘額應為 50');
})();

// 5. 結算演算法與範例旅程零和不變量驗證
(function testSettlement() {
  var st = TabiNote.settlement;
  var sample = TabiNote.sampleData.createSampleState();
  var balances = st.calculateBalances(sample.expenses, sample.members, sample.trip.homeCurrency, sample.trip.currencies);

  var sumPaid = balances.reduce(function (a, b) { return a + b.paidHome; }, 0);
  var sumOwed = balances.reduce(function (a, b) { return a + b.owedHome; }, 0);
  var sumNet = balances.reduce(function (a, b) { return a + b.netHome; }, 0);

  assertEq(sumPaid, sumOwed, '全體已墊付總額必須嚴格等於全體應負擔總額');
  assertEq(sumNet, 0, '全體淨收支總和必須為 0');

  var transfers = st.simplifyDebts(balances, 0);
  assert(transfers.length <= sample.members.length - 1, '最簡轉帳筆數不得超過 (人數 - 1)');

  // 模擬執行所有轉帳後，每人淨餘額必須全部歸零
  var sim = {};
  balances.forEach(function (b) { sim[b.memberId] = b.netHome; });
  transfers.forEach(function (t) {
    sim[t.fromId] += t.amount;
    sim[t.toId] -= t.amount;
  });
  Object.keys(sim).forEach(function (mid) {
    assertEq(sim[mid], 0, '執行結算轉帳後 ' + mid + ' 餘額必須精準歸零');
  });

  // 鏈式債務化簡測試：A 欠 B 500、B 欠 C 500 -> 應化簡為 1 筆 A -> C 500
  var chainTransfers = st.simplifyDebts([
    { memberId: 'A', netHome: -500 },
    { memberId: 'B', netHome: 0 },
    { memberId: 'C', netHome: 500 }
  ], 0);
  assertEq(chainTransfers.length, 1, '鏈式債務應化簡為 1 筆轉帳');
  assertEq(chainTransfers[0].fromId, 'A', '轉出人應為 A');
  assertEq(chainTransfers[0].toId, 'C', '收款人應為 C');
  assertEq(chainTransfers[0].amount, 500, '金額應為 500');
})();

// 6. Supabase 邀請碼與欄位映射測試
(function testSupabaseMappers() {
  var sb = TabiNote.supabaseClient;
  var code = sb.generateShareCode('tokyo');
  assert(code.length >= 10, '邀請碼長度應 >= 10，符合 RLS char_length >= 8');
  assert(/^tokyo-[a-z2-9]{10}$/.test(code), '邀請碼格式應符合規範：' + code);

  var sample = TabiNote.sampleData.createSampleState();
  var tripRow = sb.tripToRow(sample.trip, code);
  var tripBack = sb.rowToTrip(tripRow);
  assertEq(tripBack.name, sample.trip.name, 'trip 往返映射名稱一致');
  assertEq(tripBack.homeCurrency, sample.trip.homeCurrency, 'trip 往返映射本幣一致');

  var cardOrig = sample.paymentMethods[2];
  var cardBack = sb.rowToPaymentMethod(sb.paymentMethodToRow(cardOrig, 'uuid-1', 2, 'auth-uid-1'));
  assertEq(cardBack.overseasRate, cardOrig.overseasRate, 'card 海外回饋率往返映射一致');
  assertEq(cardBack.ownerId, cardOrig.ownerId, 'card 持卡人 ownerId 往返映射一致');
  assertEq(cardBack.ownerUserId, 'auth-uid-1', 'card 資料庫持卡帳號 ownerUserId 往返映射一致');
  assertEq(cardBack.rewardCap, cardOrig.rewardCap, 'card 回饋上限往返映射一致');
  assertEq(cardBack.bonusRules.length, cardOrig.bonusRules.length, 'card 加碼規則往返映射一致');

  var expOrig = sample.expenses[7]; // 自訂拆帳消費
  var expBack = sb.rowToExpense(sb.expenseToRow(expOrig, 'uuid-1'));
  assertEq(expBack.splitType, 'custom', 'expense splitType 往返映射一致');
  assertEq(expBack.shares.m3, 9500, 'expense shares jsonb 往返映射一致');
})();

// 7. 刷卡人回饋隱私隔離與獨旅模式測試
(function testPrivacyAndSoloMode() {
  var rw = TabiNote.rewards;
  var st = TabiNote.settlement;
  var sb = TabiNote.supabaseClient;
  var groupSample = TabiNote.sampleData.createSampleState();

  // 小琪 (m1) 視角：只看得到旅日極享卡與自己刷的交易回饋
  var m1Sum = rw.calculateCardSummaries(
    groupSample.expenses, groupSample.paymentMethods, groupSample.trip.homeCurrency, groupSample.trip.currencies,
    { viewerMemberId: 'm1' }
  );
  assertEq(m1Sum.cards.length, 1, 'm1 視角應只顯示 1 張屬於自己的信用卡');
  assertEq(m1Sum.cards[0].card.id, 'pm_card_j', 'm1 應看到旅日極享卡');
  assert(Boolean(m1Sum.expenseRewardById.exp_03), 'm1 應看到自己刷的飯店回饋');
  assertEq(m1Sum.expenseRewardById.exp_08, undefined, 'm1 不應看到 m2 刷的藥妝回饋');

  // 阿傑 (m2) 視角：只看得到免手續費熊本卡與自己刷的交易回饋
  var m2Sum = rw.calculateCardSummaries(
    groupSample.expenses, groupSample.paymentMethods, groupSample.trip.homeCurrency, groupSample.trip.currencies,
    { viewerMemberId: 'm2' }
  );
  assertEq(m2Sum.cards.length, 1, 'm2 視角應只顯示 1 張屬於自己的信用卡');
  assertEq(m2Sum.cards[0].card.id, 'pm_card_kuma', 'm2 應看到免手續費熊本卡');
  assert(Boolean(m2Sum.expenseRewardById.exp_08), 'm2 應看到自己刷的藥妝回饋');
  assertEq(m2Sum.expenseRewardById.exp_03, undefined, 'm2 不應看到 m1 刷的飯店回饋');

  // 昀昀 (m3) 視角：沒有設定自己的卡，不應看到任何人回饋
  var m3Sum = rw.calculateCardSummaries(
    groupSample.expenses, groupSample.paymentMethods, groupSample.trip.homeCurrency, groupSample.trip.currencies,
    { viewerMemberId: 'm3' }
  );
  assertEq(m3Sum.cards.length, 0, 'm3 視角不應看到他人信用卡');
  assertEq(m3Sum.totals.totalActualReward, 0, 'm3 回饋合計應為 0');
  assertEq(Object.keys(m3Sum.expenseRewardById).length, 0, 'm3 不應看到任何刷卡回饋徽章');

  // 獨旅模式驗證
  var solo = TabiNote.sampleData.createSoloSampleState();
  assertEq(solo.trip.mode, 'solo', '獨旅範例 mode 應為 solo');
  assertEq(solo.members.length, 1, '獨旅範例成員數應為 1');
  var soloBalances = st.calculateBalances(solo.expenses, solo.members, solo.trip.homeCurrency, solo.trip.currencies);
  assertEq(soloBalances[0].netHome, 0, '獨旅淨餘額應為 0');
  assertEq(st.simplifyDebts(soloBalances, 0).length, 0, '獨旅不應產生轉帳建議');
  var soloTripBack = sb.rowToTrip(sb.tripToRow(solo.trip, 'tabi-solotest12'));
  assertEq(soloTripBack.mode, 'solo', 'Supabase trip mode=solo 往返映射應一致');
  assertEq(soloTripBack.themeColor, 'indigo', 'Supabase trip themeColor 往返映射應一致');
  assertEq(TabiNote.constants.TRIP_THEMES.length, 7, '應提供 7 款日系灰調主題色');
  assertEq(TabiNote.constants.getTheme('sakura').accent, '#A3747F', '櫻吹雪灰粉色碼正確');
  assertEq(TabiNote.constants.getTheme('unknown').id, 'matcha', '無效主題色應 fallback 為抹茶灰綠');
})();

// 8. 即時匯率反轉與套用（保留鎖定現金匯率 vs 同步更新）測試
(function testLiveRateConversion() {
  var cur = TabiNote.currency;
  var defs = TabiNote.constants.DEFAULT_CURRENCIES;

  // 模擬 API 回傳：1 TWD = 4.8 JPY, 43.5 KRW, 0.031 USD, 780 VND
  var inverted = cur.invertRatesToHome(
    { TWD: 1, JPY: 4.8, KRW: 43.5, USD: 0.031, VND: 780 },
    'TWD',
    ['TWD', 'JPY', 'KRW', 'USD', 'VND']
  );
  assertEq(inverted.TWD, 1, '本幣反轉後必為 1');
  assertApprox(inverted.JPY, 0.2083, 0.0001, '1/4.8 應換算約 0.2083 TWD/JPY');
  assertApprox(inverted.KRW, 0.02299, 0.0001, '1/43.5 應換算約 0.02299 TWD/KRW');
  assertApprox(inverted.USD, 32.258, 0.01, '1/0.031 應換算約 32.258 TWD/USD');
  assertApprox(inverted.VND, 0.001282, 0.00001, '1/780 應換算約 0.001282 TWD/VND');

  // 測試保留鎖定現金匯率
  var keepRes = cur.applyLiveRates(defs, inverted, 'TWD', { keepLockedCashRate: true });
  assertEq(keepRes.currencies.JPY.cardRate, inverted.JPY, '刷卡匯率應更新為即時匯率');
  assertEq(keepRes.currencies.JPY.cashRate, defs.JPY.cashRate, '勾選保留時現金匯率應維持鎖定值');

  // 測試同時更新現金與刷卡匯率
  var allRes = cur.applyLiveRates(defs, inverted, 'TWD', { keepLockedCashRate: false });
  assertEq(allRes.currencies.JPY.cashRate, inverted.JPY, '未勾選保留時現金匯率應同步更新');
  assertEq(allRes.currencies.JPY.cardRate, inverted.JPY, '刷卡匯率應同步更新');
})();

// 9. 收據圖片 DataURL 解析、AI 翻譯 JSON 解析與 Supabase 欄位映射測試
(function testReceiptAiAndMapping() {
  var ai = TabiNote.receiptAi;
  var sb = TabiNote.supabaseClient;

  var parsedUrl = ai.parseDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert(Boolean(parsedUrl), '應正確解析 JPEG Data URL');
  assertEq(parsedUrl.mimeType, 'image/jpeg', 'mimeType 應為 image/jpeg');
  assertEq(parsedUrl.base64, '/9j/4AAQSkZJRg==', 'base64 內容應一致');
  assertEq(ai.parseDataUrl('invalid-url'), null, '無效 Data URL 應回傳 null');

  var fencedJson = '```json\n' + JSON.stringify({
    storeName: '松本清 澀谷店',
    originalStoreName: 'マツモトキヨシ 渋谷店',
    detectedLanguage: '日文',
    currency: 'jpy',
    totalAmount: 6360,
    suggestedCategory: 'shopping',
    items: [
      { original: 'アリナミンEXプラス', translated: '合利他命 EX PLUS', qty: 1, price: 5480 },
      { original: 'ビオレUV', translated: '碧柔防曬凝露', qty: 1, price: 880 }
    ],
    summaryZh: '共 2 項藥妝商品，免稅合計 ¥6,360'
  }) + '\n```';

  var tr = ai.parseReceiptResponse(fencedJson);
  assertEq(tr.storeName, '松本清 澀谷店', '店名應正確解析');
  assertEq(tr.currency, 'JPY', '幣別應標準化為大寫 JPY');
  assertEq(tr.totalAmount, 6360, '總金額應為 6360');
  assertEq(tr.suggestedCategory, 'shopping', '建議類別應為 shopping');
  assertEq(tr.items.length, 2, '應解析出 2 筆商品明細');
  assertEq(tr.items[0].translated, '合利他命 EX PLUS', '中文翻譯品項正確');

  var txt = ai.formatTranslationAsText(tr);
  assert(txt.indexOf('合利他命 EX PLUS') !== -1, '純文字明細應包含翻譯品項');

  // 驗證 Supabase 映射保留 receiptPhoto 與 receiptTranslation
  var expWithReceipt = {
    id: 'exp_r1',
    date: '2026-12-06',
    title: '松本清',
    category: 'shopping',
    amount: 6360,
    currency: 'JPY',
    exchangeRate: 0.21,
    payerId: 'm1',
    paymentMethodId: 'pm_cash',
    splitType: 'equal_all',
    shares: { m1: 6360 },
    note: '',
    receiptPhoto: 'data:image/jpeg;base64,/9j/4AAQ==',
    receiptTranslation: tr
  };
  var back = sb.rowToExpense(sb.expenseToRow(expWithReceipt, 'trip-uuid'));
  assertEq(back.receiptPhoto, expWithReceipt.receiptPhoto, 'receiptPhoto 往返映射一致');
  assertEq(back.receiptTranslation.storeName, '松本清 澀谷店', 'receiptTranslation 往返映射一致');

  // 測試動態模型排序與思考段落過濾
  var ranked = ai.rankGeminiModels([
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] }
  ]);
  assertEq(ranked[0], 'gemini-3.8-flash', '應優先選出最新版本的 Flash 多模態模型');
  assertEq(ranked[1], 'gemini-2.5-flash-lite', '第 2 順位應交錯排入高吞吐 Flash-Lite 以避開尖峰 503');
  assertEq(ranked.indexOf('gemini-2.5-flash-tts'), -1, '應排除純 TTS 模型');

  var extracted = ai.extractCandidateText({
    candidates: [{
      content: {
        parts: [
          { thought: true, text: '內部思考過程...' },
          { text: '{"storeName":"一蘭拉麵","items":[]}' }
        ]
      }
    }]
  });
  assertEq(extracted, '{"storeName":"一蘭拉麵","items":[]}', '應過濾 thought 思考段落並擷取最終 JSON');
})();

// 10. 圖表匯總自選日期篩選測試
(function testAnalyticsDateFilter() {
  var filterFn = TabiNote.views.filterExpensesByDate;
  var sample = TabiNote.sampleData.createSampleState();

  assertEq(filterFn(sample.expenses, { mode: 'all' }).length, 12, '全部日期應包含全部 12 筆消費');
  assertEq(filterFn(sample.expenses, { mode: 'single', singleDate: '2026-12-02' }).length, 4, '單日 12/02 應有 4 筆消費');
  assertEq(filterFn(sample.expenses, { mode: 'single', singleDate: '2026-12-06' }).length, 1, '單日 12/06 應有 1 筆消費');
  assertEq(filterFn(sample.expenses, { mode: 'range', startDate: '2026-12-03', endDate: '2026-12-04' }).length, 5, '區間 12/03~12/04 應有 5 筆消費');
  assertEq(filterFn(sample.expenses, { mode: 'range', startDate: '2026-12-10', endDate: '2026-12-12' }).length, 0, '超出旅程區間應為 0 筆');
})();

// 11. 收據逐項分帳（單選、複選、未指派規則、稅金比例攤提與均分差額）測試
(function testReceiptItemSplit() {
  var calcFn = TabiNote.settlement.calculateReceiptItemShares;
  var members = ['m1', 'm2', 'm3'];

  // 情境 A：10% 消費稅按比例攤提（m1 獨買 8000、m2 獨買 2000，含稅實付 11000）
  var resTax = calcFn({
    items: [
      { price: 8000, assignees: ['m1'] },
      { price: 2000, assignees: ['m2'] }
    ],
    totalAmount: 11000,
    allMemberIds: members,
    unassignedRule: 'ignore',
    diffMode: 'proportional',
    decimals: 0
  });
  assertEq(resTax.isReady, true, '已指派品項應可計算');
  assertEq(resTax.diff, 1000, '稅金差額應為 1000');
  assertEq(resTax.shares.m1, 8800, 'm1 應依 8:2 比例攤提稅金後為 8800');
  assertEq(resTax.shares.m2, 2200, 'm2 應依 8:2 比例攤提稅金後為 2200');
  assertEq(resTax.shares.m3, undefined, '未買東西的 m3 不應分攤');

  // 情境 B：多選合分 + 未勾選品項全員平分（m1/m2 合吃 1000，未勾選 3000 全員平分 -> m1 1500, m2 1500, m3 1000）
  var resShared = calcFn({
    items: [
      { price: 1000, assignees: ['m1', 'm2'] },
      { price: 3000, assignees: [] }
    ],
    totalAmount: 4000,
    allMemberIds: members,
    unassignedRule: 'equal_all',
    diffMode: 'proportional',
    decimals: 0
  });
  assertEq(resShared.shares.m1, 1500, 'm1 應為 500 + 1000 = 1500');
  assertEq(resShared.shares.m2, 1500, 'm2 應為 500 + 1000 = 1500');
  assertEq(resShared.shares.m3, 1000, 'm3 應為 1000');

  // 情境 C：折價券折扣（明細 10000 折抵後實付 9000）+ 均分差額模式（2 位參與者各折 500）
  var resDisc = calcFn({
    items: [
      { price: 7000, assignees: ['m1'] },
      { price: 3000, assignees: ['m2'] }
    ],
    totalAmount: 9000,
    allMemberIds: members,
    unassignedRule: 'ignore',
    diffMode: 'equal',
    decimals: 0
  });
  assertEq(resDisc.diff, -1000, '折扣差額應為 -1000');
  assertEq(resDisc.shares.m1, 6500, '均分折扣 m1 應為 6500');
  assertEq(resDisc.shares.m2, 2500, '均分折扣 m2 應為 2500');
  assertEq(resDisc.shares.m1 + resDisc.shares.m2, 9000, '總和必須精準等於實付 9000');

  // 情境 D：收據中含有負數自動折扣項目（指定給特定人的商品折扣 -500）
  var resNegItem = calcFn({
    items: [
      { price: 2500, assignees: ['m1'] },
      { price: -500, assignees: ['m1'] },
      { price: 1000, assignees: ['m2'] }
    ],
    totalAmount: 3000,
    allMemberIds: members,
    unassignedRule: 'ignore',
    diffMode: 'proportional',
    decimals: 0
  });
  assertEq(resNegItem.shares.m1, 2000, 'm1 扣除專屬負數折扣後應為 2000');
  assertEq(resNegItem.shares.m2, 1000, 'm2 維持 1000');
})();

// 12. 多趟旅程管理、舊版資料無損遷移與切換刪除保護測試
(function testMultiTripStorage() {
  var mem = {};
  globalThis.localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem: function (k, v) { mem[k] = String(v); },
    removeItem: function (k) { delete mem[k]; }
  };

  // 模擬舊版 v1 單旅程資料
  var legacyTrip = TabiNote.sampleData.createSampleState();
  legacyTrip.trip.name = '舊版東京紀錄';
  globalThis.localStorage.setItem('tabinote_state_v1', JSON.stringify(legacyTrip));

  var migrated = TabiNote.storage.loadLocalState();
  assertEq(migrated.trip.name, '舊版東京紀錄', '應無損遷移舊版 v1 旅程');
  assertEq(TabiNote.storage.listTrips().length, 1, '遷移後清單應有 1 段旅程');

  // 新增第 2 段獨旅旅程（不應覆蓋原本的東京紀錄）
  var soloTrip = TabiNote.sampleData.createSoloSampleState();
  soloTrip.trip.name = '2027 釜山獨旅';
  soloTrip.trip.themeColor = 'sakura';
  var added = TabiNote.storage.addTripToList(soloTrip);
  assertEq(TabiNote.storage.listTrips().length, 2, '新增後清單應保留 2 段獨立旅程');
  assertEq(TabiNote.storage.loadLocalState().trip.name, '2027 釜山獨旅', '新增後應自動切換為新旅程');

  // 切回原本的第 1 段旅程
  var switched = TabiNote.storage.switchToTrip(migrated.localId);
  assertEq(switched.trip.name, '舊版東京紀錄', '應可無損切回原東京紀錄');
  assertEq(switched.expenses.length, 12, '原東京紀錄 12 筆消費應完整保留');

  // 刪除第 2 段旅程並確認最後一段不可刪除
  var del1 = TabiNote.storage.deleteTripFromList(added.localId);
  assertEq(del1.deleted, true, '應成功刪除第 2 段旅程');
  assertEq(TabiNote.storage.listTrips().length, 1, '刪除後剩餘 1 段旅程');
  var delLast = TabiNote.storage.deleteTripFromList(migrated.localId);
  assertEq(delLast.deleted, false, '最後 1 段旅程應受保護不可刪除');

  // 模擬拉取 2 筆全新雲端旅程（無 localId）時，不得覆蓋既有本機旅程，且兩筆雲端旅程都應獨立保存
  var cloudA = TabiNote.sampleData.createEmptyState('group', 'indigo');
  cloudA.trip.name = '雲端沖繩';
  cloudA.cloud = { tripId: 'uuid-a', shareCode: 'tabi-aaaaaaaaaa' };
  var cloudB = TabiNote.sampleData.createEmptyState('solo', 'sakura');
  cloudB.trip.name = '雲端福岡';
  cloudB.cloud = { tripId: 'uuid-b', shareCode: 'tabi-bbbbbbbbbb' };

  TabiNote.storage.saveLocalState(cloudA, true);
  TabiNote.storage.saveLocalState(cloudB, true);
  var afterCloudSync = TabiNote.storage.listTrips();
  assertEq(afterCloudSync.length, 3, '同步 2 筆新雲端旅程後應保留原本機旅程共 3 趟');
  assertEq(
    afterCloudSync.some(function (e) { return e.state.trip.name === '舊版東京紀錄' && !(e.state.cloud && e.state.cloud.shareCode); }),
    true,
    '既有本機旅程不可被雲端同步覆蓋'
  );
  assertEq(
    afterCloudSync.some(function (e) { return e.state.trip.name === '雲端沖繩'; }) &&
    afterCloudSync.some(function (e) { return e.state.trip.name === '雲端福岡'; }),
    true,
    '多筆新雲端旅程皆應各自保存且互不覆蓋'
  );
  // 重複同步同一筆雲端旅程應更新原地、不產生重複項
  cloudA.trip.name = '雲端沖繩（已更新）';
  TabiNote.storage.saveLocalState(cloudA, true);
  assertEq(TabiNote.storage.listTrips().length, 3, '重複同步既有雲端旅程不應重複新增');
  assertEq(
    TabiNote.storage.listTrips().some(function (e) { return e.state.trip.name === '雲端沖繩（已更新）'; }),
    true,
    '重複同步應正確更新既有雲端旅程名稱'
  );

  // 測試親友初次進入歡迎畫面判斷邏輯
  var freshMem = {};
  globalThis.localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(freshMem, k) ? freshMem[k] : null; },
    setItem: function (k, v) { freshMem[k] = String(v); },
    removeItem: function (k) { delete freshMem[k]; }
  };
  var emptyFresh = TabiNote.storage.loadLocalState();
  assertEq(TabiNote.storage.shouldShowWelcome(emptyFresh, 'local', ''), true, '全新訪客開首頁應顯示歡迎畫面');
  assertEq(TabiNote.storage.shouldShowWelcome(emptyFresh, 'local', 'tabi-12345678'), false, '帶旅伴邀請碼應直接顯示邀請橫幅不擋歡迎頁');
  assertEq(TabiNote.storage.shouldShowWelcome(emptyFresh, 'cloud', ''), false, '已載入雲端旅程不應顯示歡迎頁');
  TabiNote.storage.markOnboarded();
  assertEq(TabiNote.storage.shouldShowWelcome(emptyFresh, 'local', ''), false, '完成引導後下次開啟不應重複顯示歡迎頁');

  // 測試個人自付 (personal) 模式：由付款人 100% 負擔且不產生旅伴間債權債務
  var personalShares = TabiNote.settlement.buildShares({
    splitType: 'personal',
    totalAmount: 2400,
    payerId: 'm2',
    allMemberIds: ['m1', 'm2', 'm3'],
    decimals: 0
  });
  assertEq(personalShares.m2, 2400, '個人自付應由付款人 m2 全額負擔');
  assertEq(Object.keys(personalShares).length, 1, '個人自付不應分攤給其他旅伴');
  var personalBalances = TabiNote.settlement.calculateBalances(
    [{ amount: 2400, currency: 'JPY', exchangeRate: 0.21, payerId: 'm2', splitType: 'full_behalf', shares: personalShares }],
    [{ id: 'm1', name: 'A' }, { id: 'm2', name: 'B' }, { id: 'm3', name: 'C' }],
    'TWD',
    TabiNote.constants.DEFAULT_CURRENCIES
  );
  assertEq(TabiNote.settlement.simplifyDebts(personalBalances, 0).length, 0, '個人自付不應產生任何轉帳建議');

  // 測試私密消費 (isPrivate) 資料庫列轉換：僅私密消費寫入 private_owner_id，共用消費必須為 null
  var privRow = TabiNote.supabaseClient.expenseToRow(
    { id: 'e_priv', date: '2026-12-07', title: '伴手禮', category: 'shopping', amount: 3000, currency: 'JPY', exchangeRate: 0.21, payerId: 'm1', paymentMethodId: 'pm_cash', splitType: 'full_behalf', shares: { m1: 3000 }, isPrivate: true },
    'trip-uuid',
    'user-uuid-1'
  );
  assertEq(privRow.private_owner_id, 'user-uuid-1', '私密消費應寫入目前登入者的 private_owner_id');
  var restoredPriv = TabiNote.supabaseClient.rowToExpense(privRow);
  assertEq(restoredPriv.isPrivate, true, '從資料庫還原私密消費時 isPrivate 應為 true');
  assertEq(restoredPriv.privateOwnerId, 'user-uuid-1', '從資料庫還原應保留 privateOwnerId');

  var pubRow = TabiNote.supabaseClient.expenseToRow(
    { id: 'e_pub', date: '2026-12-07', title: '拉麵', category: 'food', amount: 2000, currency: 'JPY', exchangeRate: 0.21, payerId: 'm1', paymentMethodId: 'pm_cash', splitType: 'equal_all', shares: { m1: 1000, m2: 1000 }, isPrivate: false },
    'trip-uuid',
    'user-uuid-1'
  );
  assertEq(pubRow.private_owner_id, null, '共同消費的 private_owner_id 必須為 null');
  assertEq(TabiNote.supabaseClient.rowToExpense(pubRow).isPrivate, false, '共同消費還原後 isPrivate 應為 false');

  // 測試圖表匯總「全部 / 團體花費 / 個人花費」分頁過濾邏輯
  var mixedExpenses = [
    { id: 'x1', payerId: 'm1', splitType: 'equal_all', shares: { m1: 500, m2: 500 }, isPrivate: false },
    { id: 'x2', payerId: 'm1', splitType: 'full_behalf', shares: { m2: 800 }, isPrivate: false },
    { id: 'x3', payerId: 'm1', splitType: 'full_behalf', shares: { m1: 1200 }, isPrivate: true },
    { id: 'x4', payerId: 'm1', splitType: 'full_behalf', shares: { m1: 600 }, isPrivate: false }
  ];
  assertEq(TabiNote.views.filterExpensesByScope(mixedExpenses, 'all').length, 4, '全部花費應包含全部 4 筆');
  assertEq(TabiNote.views.filterExpensesByScope(mixedExpenses, 'group').length, 2, '團體花費應只包含平分與幫旅伴代墊 2 筆');
  assertEq(TabiNote.views.filterExpensesByScope(mixedExpenses, 'personal').length, 2, '個人花費應包含私密與個人自付 2 筆');

  // 測試最後 1 趟為雲端旅程時仍可刪除，並自動補上空白本機旅程不致清單為空
  var soloCloudMem = {};
  globalThis.localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(soloCloudMem, k) ? soloCloudMem[k] : null; },
    setItem: function (k, v) { soloCloudMem[k] = String(v); },
    removeItem: function (k) { delete soloCloudMem[k]; }
  };
  var onlyCloud = TabiNote.sampleData.createEmptyState('group', 'matcha');
  onlyCloud.trip.name = '唯一雲端旅程';
  onlyCloud.cloud = { tripId: 'uuid-only', shareCode: 'tabi-only123456', isOwner: true };
  var savedOnlyCloud = TabiNote.storage.saveLocalState(onlyCloud);
  // 移除初始化預設的空白旅程，確保清單只剩 1 趟雲端旅程
  var allNow = TabiNote.storage.listTrips();
  allNow.forEach(function (e) {
    if (e.localId !== savedOnlyCloud.localId) TabiNote.storage.deleteTripFromList(e.localId);
  });
  assertEq(TabiNote.storage.listTrips().length, 1, '此時清單應僅剩 1 趟雲端旅程');
  var delOnlyCloud = TabiNote.storage.deleteTripFromList(savedOnlyCloud.localId);
  assertEq(delOnlyCloud.deleted, true, '最後 1 趟雲端旅程應可成功刪除');
  assertEq(Boolean(delOnlyCloud.activeState.cloud && delOnlyCloud.activeState.cloud.shareCode), false, '刪除唯一雲端旅程後應自動切換至全新本機旅程');

  // 測試信用卡加碼規則個別上限：基本海外 1% 無上限 + 日本實體加碼 +5% 上限 TWD 500
  var capCard = {
    id: 'pm_card_bcap',
    type: 'card',
    name: '旅日神卡',
    domesticRate: 1.0,
    overseasRate: 1.0,
    fxFeeRate: 1.5,
    rewardCap: null, // 基本無上限
    bonusRules: [
      { id: 'br_jp', label: '日本實體加碼', category: 'all', currency: 'JPY', extraRate: 5.0, rewardCap: 500 }
    ]
  };
  var capExpenses = [
    // 第 1 筆：折合 TWD 8,000 -> 基本 80 + 加碼 400 = 480（加碼剩 100）
    { id: 'ex_b1', date: '2026-12-01', amount: 40000, currency: 'JPY', exchangeRate: 0.2, category: 'shopping', payerId: 'm1', paymentMethodId: 'pm_card_bcap' },
    // 第 2 筆：折合 TWD 6,000 -> 基本 60 + 加碼原 300 封頂剩 100 = 160（加碼超額 200 未計入）
    { id: 'ex_b2', date: '2026-12-02', amount: 30000, currency: 'JPY', exchangeRate: 0.2, category: 'shopping', payerId: 'm1', paymentMethodId: 'pm_card_bcap' }
  ];
  var capSummary = TabiNote.rewards.calculateCardSummaries(capExpenses, [capCard], 'TWD', TabiNote.constants.DEFAULT_CURRENCIES);
  var cardSum = capSummary.cards[0];
  assertEq(cardSum.actualReward, 640, '基本 140（無上限）+ 加碼封頂 500 總回饋應為 640');
  assertEq(cardSum.cappedOutAmount, 200, '加碼超額 200 應計入 cappedOutAmount');
  assertEq(cardSum.bonusRuleSummaries[0].actualReward, 500, '加碼規則實際回饋應剛好封頂 500');
  assertEq(cardSum.bonusRuleSummaries[0].remainingCap, 0, '加碼規則剩餘額度應為 0');
  assertEq(cardSum.bonusRuleSummaries[0].capStatus, 'reached', '加碼規則狀態應為 reached');
  assertEq(capSummary.expenseRewardById.ex_b2.isCapped, true, '第 2 筆消費應標記為觸及上限');
  assertEq(capSummary.expenseRewardById.ex_b2.actualReward, 160, '第 2 筆實際回饋應為基本 60 + 剩餘加碼 100 = 160');

  // 測試帳號綁定信用卡夾：登入 Google 帳號後，即使 activeMemberId 不同仍應顯示自己的卡，且合併進新旅程不重複
  TabiNote.storage.setAuthUser({ id: 'user_google_1', name: '小美', email: 'me@example.com' });
  var myAccountCard = {
    id: 'uc_jcard',
    accountCardId: 'uc_jcard',
    type: 'card',
    name: '富邦J卡',
    color: '#5C7C6B',
    ownerId: 'm_3',
    ownerUserId: 'user_google_1',
    domesticRate: 1.0,
    overseasRate: 3.0,
    fxFeeRate: 1.5,
    rewardCap: 1000,
    bonusRules: [{ id: 'br_1', label: '日本實體', category: 'all', currency: 'JPY', extraRate: 3.0, rewardCap: 600 }]
  };
  var crossMemberSum = TabiNote.rewards.calculateCardSummaries(
    [{ id: 'ex_cm', date: '2026-12-08', amount: 10000, currency: 'JPY', exchangeRate: 0.2, category: 'food', payerId: 'm_3', paymentMethodId: 'uc_jcard' }],
    [myAccountCard],
    'TWD',
    TabiNote.constants.DEFAULT_CURRENCIES,
    { viewerMemberId: 'm_1', viewerUserId: 'user_google_1' }
  );
  assertEq(crossMemberSum.cards.length, 1, '已登入 Google 帳號時，不應因對應旅伴 ID 不同而隱藏自己的信用卡');
  assertEq(crossMemberSum.cards[0].actualReward, 120, '應正常計算帳號綁定信用卡的回饋金額');

  TabiNote.storage.saveAccountCards([myAccountCard]);
  var joinedTrip = TabiNote.sampleData.createEmptyState('group', 'matcha');
  joinedTrip.paymentMethods = [{ id: 'pm_cash', type: 'cash', name: '現金', color: '#7D9282' }];
  var merged1 = TabiNote.storage.mergeAccountCardsIntoState(joinedTrip, 'm_1');
  assertEq(merged1.changed, true, '加入新旅程時應自動帶入帳號綁定的信用卡');
  assertEq(merged1.state.paymentMethods.filter(function (p) { return p.type === 'card'; }).length, 1, '合併後應包含 1 張帳號信用卡');
  var merged2 = TabiNote.storage.mergeAccountCardsIntoState(merged1.state, 'm_1');
  assertEq(merged2.changed, false, '重複合併不應重複新增同名信用卡');
  TabiNote.storage.setAuthUser(null);

  delete globalThis.localStorage;
})();

print('====================================');
print('測試結果：通過 ' + passed + ' 項，失敗 ' + failed + ' 項');
print('====================================');

if (failed > 0) {
  throw new Error('單元測試失敗：共 ' + failed + ' 項未通過');
}
