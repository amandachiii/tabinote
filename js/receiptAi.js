(function (root) {
  'use strict';

  var TabiNote = (root.TabiNote = root.TabiNote || {});
  var cachedModelsByKey = {};

  /**
   * 前端 Canvas 自動壓縮收據照片（預設最大寬度 1080px、JPEG 0.78，保留清晰文字且大幅減小體積）
   */
  function compressReceiptImage(file, opts) {
    var options = opts || {};
    var maxWidth = options.maxWidth || 1080;
    var quality = options.quality || 0.78;

    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error('未選擇任何圖片檔案'));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () {
        reject(new Error('讀取圖片失敗'));
      };
      reader.onload = function (ev) {
        var img = new Image();
        img.onerror = function () {
          reject(new Error('不支援的圖片格式'));
        };
        img.onload = function () {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);

          var dataUrl = canvas.toDataURL('image/jpeg', quality);
          var sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
          resolve({
            dataUrl: dataUrl,
            mimeType: 'image/jpeg',
            width: w,
            height: h,
            sizeKb: sizeKb
          });
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * 拆解 Data URL 為 mimeType 與純 base64 字串
   */
  function parseDataUrl(dataUrl) {
    var str = String(dataUrl || '');
    var match = str.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      return null;
    }
    return {
      mimeType: match[1],
      base64: match[2]
    };
  }

  /**
   * 從 Gemini generateContent 回應中擷取非思考區塊的文字內容
   */
  function extractCandidateText(json) {
    var parts =
      json &&
      json.candidates &&
      json.candidates[0] &&
      json.candidates[0].content &&
      json.candidates[0].content.parts;
    if (!Array.isArray(parts) || parts.length === 0) return '';

    // 過濾掉新版思考型模型的 thought 段落，只保留正式輸出文字
    var nonThought = parts
      .filter(function (p) { return p && typeof p.text === 'string' && !p.thought; })
      .map(function (p) { return p.text; })
      .join('\n')
      .trim();

    if (nonThought) return nonThought;

    return parts
      .filter(function (p) { return p && typeof p.text === 'string'; })
      .map(function (p) { return p.text; })
      .join('\n')
      .trim();
  }

  /**
   * 安全解析 Gemini 回傳的結構化收據翻譯 JSON（容許 markdown code fence 包裹）
   */
  function parseReceiptResponse(rawText) {
    var cleaned = String(rawText || '').trim();
    if (!cleaned) {
      throw new Error('AI 未回傳任何翻譯內容');
    }
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

    var data;
    try {
      data = JSON.parse(cleaned);
    } catch (_) {
      var start = cleaned.indexOf('{');
      var end = cleaned.lastIndexOf('}');
      if (start !== -1 && end > start) {
        data = JSON.parse(cleaned.slice(start, end + 1));
      } else {
        throw new Error('無法解析 AI 回傳的翻譯格式');
      }
    }

    var allowedCats = ['food', 'transport', 'lodging', 'shopping', 'entertainment', 'other'];
    var suggestedCat = allowedCats.indexOf(data.suggestedCategory) !== -1 ? data.suggestedCategory : null;

    var items = Array.isArray(data.items)
      ? data.items.map(function (it) {
        return {
          original: String((it && it.original) || '').trim(),
          translated: String((it && it.translated) || (it && it.original) || '').trim(),
          qty: it && it.qty !== undefined && it.qty !== null && it.qty !== '' ? Number(it.qty) : 1,
          price: it && it.price !== undefined && it.price !== null && it.price !== '' ? Number(it.price) : null
        };
      }).filter(function (it) { return Boolean(it.translated || it.original); })
      : [];

    var totalNum = data.totalAmount !== undefined && data.totalAmount !== null && data.totalAmount !== ''
      ? Number(data.totalAmount)
      : null;
    if (totalNum !== null && (!isFinite(totalNum) || totalNum <= 0)) {
      totalNum = null;
    }

    return {
      storeName: String(data.storeName || '').trim(),
      originalStoreName: String(data.originalStoreName || '').trim(),
      detectedLanguage: String(data.detectedLanguage || '外語').trim(),
      currency: data.currency ? String(data.currency).toUpperCase().trim() : null,
      totalAmount: totalNum,
      suggestedCategory: suggestedCat,
      items: items,
      summaryZh: String(data.summaryZh || '').trim(),
      translatedAt: new Date().toISOString()
    };
  }

  /**
   * 依模型名稱評分，挑出最適合收據辨識與翻譯的最新多模態 Flash 模型
   */
  function rankGeminiModels(modelsList) {
    var excludePattern = /(embedding|imagen|veo|tts|audio|live|aqa|robotics|computer-use|image-generation|gemma|learnlm|nano|gemini-1\.|gemini-2\.0)/i;

    var candidates = (modelsList || [])
      .filter(function (m) {
        if (!m || !m.name) return false;
        var methods = m.supportedGenerationMethods || [];
        if (methods.indexOf('generateContent') === -1) return false;
        var shortName = String(m.name).replace(/^models\//, '');
        if (shortName.indexOf('gemini') === -1) return false;
        if (excludePattern.test(shortName)) return false;
        return true;
      })
      .map(function (m) {
        var id = String(m.name).replace(/^models\//, '');
        var score = 0;

        // 優先選擇最新穩定的 flash 系列
        if (id === 'gemini-flash-latest') score += 500;
        if (/flash/i.test(id)) score += 300;
        if (/flash-lite/i.test(id)) score -= 20;
        if (/pro/i.test(id)) score += 120;

        // 版本號越高越優先（例如 3.8 > 3.6 > 2.5 > 2.0）
        var verMatch = id.match(/gemini-(\d+)(?:\.(\d+))?/i);
        if (verMatch) {
          var major = Number(verMatch[1] || 0);
          var minor = Number(verMatch[2] || 0);
          score += major * 100 + minor * 10;
        }

        // 穩定版略優先於 preview / exp / thinking-exp
        if (/(preview|exp)/i.test(id)) score -= 15;
        if (/-\d{3}$/.test(id)) score -= 5;

        return { id: id, score: score };
      });

    candidates.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.id < b.id ? -1 : 1;
    });

    var seen = {};
    var out = [];
    candidates.forEach(function (c) {
      if (!seen[c.id]) {
        seen[c.id] = true;
        out.push(c.id);
      }
    });

    // 交錯排列不同模型池（主力 Flash / 高吞吐 Flash-Lite / Pro），避免單一模型尖峰 503 時把重試次數耗盡
    var flashMain = out.filter(function (id) { return /flash/i.test(id) && !/lite/i.test(id); });
    var flashLite = out.filter(function (id) { return /flash-lite|lite/i.test(id); });
    var others = out.filter(function (id) { return flashMain.indexOf(id) === -1 && flashLite.indexOf(id) === -1; });

    var diverse = [];
    var maxLen = Math.max(flashMain.length, flashLite.length, others.length);
    for (var i = 0; i < maxLen; i++) {
      if (flashMain[i]) diverse.push(flashMain[i]);
      if (flashLite[i]) diverse.push(flashLite[i]);
      if (others[i]) diverse.push(others[i]);
    }
    return diverse;
  }

  function safeParseJsonText(text) {
    try {
      return JSON.parse(text);
    } catch (_) {
      return null;
    }
  }

  /**
   * 查詢目前 API Key 實際支援的最新 Gemini 模型清單（未來官方更新型號也不會失效）
   */
  function discoverAvailableModels(apiKey, forceRefresh) {
    var cleanKey = String(apiKey || '').trim();
    if (!cleanKey) {
      return Promise.reject(new Error('請先填入 Gemini API Key'));
    }
    if (!forceRefresh && cachedModelsByKey[cleanKey] && cachedModelsByKey[cleanKey].length > 0) {
      return Promise.resolve(cachedModelsByKey[cleanKey].slice());
    }

    var url = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=' + encodeURIComponent(cleanKey);
    return fetch(url)
      .then(function (res) {
        return res.text().then(function (txt) {
          var json = safeParseJsonText(txt);
          if (!res.ok) {
            var msg = (json && json.error && json.error.message) || ('HTTP ' + res.status);
            var err = new Error(msg);
            err.status = res.status;
            throw err;
          }
          var ranked = rankGeminiModels((json && json.models) || []);
          if (ranked.length === 0) {
            throw new Error('此 API Key 查無可用的 Gemini 多模態模型');
          }
          cachedModelsByKey[cleanKey] = ranked;
          return ranked.slice();
        });
      });
  }

  /**
   * 測試 Gemini API Key 是否有效，並回傳最佳可用模型名稱
   */
  function testGeminiKey(apiKey) {
    return discoverAvailableModels(apiKey, true).then(function (models) {
      return {
        ok: true,
        bestModel: models[0],
        modelCount: models.length
      };
    });
  }

  /**
   * 呼叫 Google Gemini Vision API 自動辨識收據照片並翻譯成繁體中文明細
   */
  function translateReceiptImage(dataUrl, apiKey, availableCurrencies) {
    var cleanKey = String(apiKey || '').trim();
    if (!cleanKey) {
      return Promise.reject(new Error('尚未設定 Gemini API Key，請先至「設定 → 雲端與 AI 翻譯」填入免費金鑰。'));
    }

    var parsedImg = parseDataUrl(dataUrl);
    if (!parsedImg) {
      return Promise.reject(new Error('收據圖片格式無效'));
    }

    if (typeof fetch !== 'function') {
      return Promise.reject(new Error('目前環境不支援網路呼叫 AI 翻譯'));
    }

    var curList = (availableCurrencies && availableCurrencies.length > 0)
      ? availableCurrencies.join(', ')
      : 'TWD, JPY, KRW, USD, EUR, THB';

    var prompt =
      '你是一位精準的旅遊收據 OCR 與繁體中文翻譯助手。請仔細辨識這張收據或消費明細照片，並只回傳一個純 JSON 物件（不要多餘說明文字），格式如下：\n' +
      '{\n' +
      '  "storeName": "店家或消費場所的繁體中文名稱（若無法辨識填空字串）",\n' +
      '  "originalStoreName": "收據上的原文店名",\n' +
      '  "detectedLanguage": "偵測到的主要語言（例如：日文、韓文、英文、泰文、繁體中文）",\n' +
      '  "currency": "3碼幣別代碼（優先從以下判斷：' + curList + '，無法判斷則填 null）",\n' +
      '  "totalAmount": 總金額純數字（例如 4850，無法判斷則填 null）,\n' +
      '  "suggestedCategory": "從 food, transport, lodging, shopping, entertainment, other 中選一個最符合的類別",\n' +
      '  "items": [\n' +
      '    { "original": "收據原文品項", "translated": "自然準確的台灣繁體中文翻譯", "qty": 數量數字, "price": 該項小計數字或 null }\n' +
      '  ],\n' +
      '  "summaryZh": "一句簡短繁體中文摘要（例如含稅/免稅資訊、消費重點）"\n' +
      '}\n' +
      '請務必使用台灣常用的繁體中文詞彙翻譯（例如：生魚片、拉麵、藥妝、含稅、免稅）。';

    var body = {
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: parsedImg.mimeType,
                data: parsedImg.base64
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048,
        responseMimeType: 'application/json'
      }
    };

    function callModel(modelName) {
      var endpoint =
        'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(modelName) +
        ':generateContent?key=' +
        encodeURIComponent(cleanKey);

      return fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).then(function (res) {
        return res.text().then(function (txt) {
          var json = safeParseJsonText(txt);
          if (!res.ok) {
            var errMsg = (json && json.error && json.error.message) || ('HTTP ' + res.status);
            var err = new Error('[' + modelName + '] ' + errMsg);
            err.status = res.status;
            throw err;
          }
          var text = extractCandidateText(json);
          var parsed = parseReceiptResponse(text);
          parsed.modelUsed = modelName;
          return parsed;
        });
      });
    }

    function trySequentially(models, idx, lastErr) {
      if (idx >= models.length || idx >= 8) {
        return Promise.reject(lastErr || new Error('所有可用模型目前皆忙碌，請稍後幾秒再試一次'));
      }
      return callModel(models[idx]).catch(function (err) {
        // 若是金鑰本身無效 (401/403)，無需重試其他模型
        if (err && (err.status === 401 || err.status === 403)) {
          throw new Error('Gemini API Key 無效或無權限（' + err.message + '）');
        }
        return new Promise(function (resolve) {
          setTimeout(resolve, err && err.status === 503 ? 350 : 50);
        }).then(function () {
          return trySequentially(models, idx + 1, err);
        });
      });
    }

    return discoverAvailableModels(cleanKey, false)
      .catch(function (err) {
        if (err && (err.status === 401 || err.status === 403)) throw err;
        return ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
      })
      .then(function (models) {
        return trySequentially(models, 0, null);
      });
  }

  /**
   * 將收據翻譯結果整理成便於複製或填入備註的純文字
   */
  function formatTranslationAsText(translation) {
    if (!translation) return '';
    var lines = [];
    if (translation.storeName) {
      lines.push('店家：' + translation.storeName + (translation.originalStoreName && translation.originalStoreName !== translation.storeName ? ' (' + translation.originalStoreName + ')' : ''));
    }
    if (Array.isArray(translation.items) && translation.items.length > 0) {
      translation.items.forEach(function (it) {
        var qtyStr = it.qty && it.qty !== 1 ? ' ×' + it.qty : '';
        var priceStr = it.price !== null && it.price !== undefined ? ' · ' + it.price : '';
        lines.push('・' + it.translated + qtyStr + priceStr);
      });
    }
    if (translation.summaryZh) {
      lines.push(translation.summaryZh);
    }
    return lines.join('\n');
  }

  TabiNote.receiptAi = {
    compressReceiptImage: compressReceiptImage,
    parseDataUrl: parseDataUrl,
    extractCandidateText: extractCandidateText,
    parseReceiptResponse: parseReceiptResponse,
    rankGeminiModels: rankGeminiModels,
    discoverAvailableModels: discoverAvailableModels,
    testGeminiKey: testGeminiKey,
    translateReceiptImage: translateReceiptImage,
    formatTranslationAsText: formatTranslationAsText
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
