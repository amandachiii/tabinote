# Supabase 雲端多人同步設定指南

**旅帳 TabiNote** 預設可直接在本機離線模式試用；當你準備好與旅伴透過專屬連結即時共同記帳時，只需 5 分鐘完成以下 Supabase 設定即可啟用雲端同步。

---

## 步驟一：建立免費 Supabase 專案

1. 前往 [Supabase 官網](https://supabase.com/) 並登入帳號（支援 GitHub 登入）。
2. 點擊 **New project**，選擇 Organization，填寫專案名稱（例如 `tabinote`）與資料庫密碼，區域建議選擇離台灣較近的 **Northeast Asia (Tokyo)** 或 **Southeast Asia (Singapore)**。
3. 等待約 1–2 分鐘讓專案初始化完成。

---

## 步驟二：執行建表與安全隔離 SQL

1. 在 Supabase 專案左側選單點擊 **SQL Editor** → **New query**。
2. 打開本專案中的 `supabase/schema.sql`，**全選並複製**全部內容貼進 SQL Editor。
3. 點擊右下角 **Run**（或按 `Cmd + Enter`）。
4. 確認下方顯示 `Success. No rows returned`，即代表以下項目已全部建置完成：
   - 5 張資料表：`trips`、`trip_members`、`payment_methods`、`expenses`、`settled_transfers`
   - 索引與外鍵級聯設定
   - Row Level Security (RLS) 安全隔離（必須攜帶對應旅程的 `x-trip-code` 標頭才能讀寫）
   - Supabase Realtime 即時同步廣播

---

## 步驟三：取得 API URL 與公開金鑰

1. 在 Supabase 左側選單點擊 **Project Settings（齒輪）** → **API**（或 **API Keys**）。
2. 記下以下兩個值：
   - **Project URL**：形如 `https://xxxxxxxxxxxx.supabase.co`
   - **Publishable key**（`sb_publishable_...`）或舊版 **anon public key**（`eyJhbG...`）

> ⚠️ **安全提醒**：請**絕對不要**在前端網頁中填入 `service_role` 或 `secret` 金鑰！前端只需使用公開的 Publishable / Anon Key 即可。

---

## 步驟四：在旅帳網頁連線 Supabase（任選一種方式）

### 方式 A：直接寫入設定檔（推薦，部署給旅伴時免重複輸入）
打開 `js/config.js`，將你的 Project URL 與 Publishable / Anon Key 填入：

```js
window.TABINOTE_CONFIG = {
  SUPABASE_URL: "https://你的專案ID.supabase.co",
  SUPABASE_ANON_KEY: "你的_publishable_或_anon_key"
};
```

### 方式 B：直接在網頁介面中測試（免改程式碼）
1. 開啟網頁後點擊右上角 **設定** → **雲端同步（Supabase）** 分頁。
2. 貼上 **Project URL** 與 **Publishable / Anon Key**，點擊 **儲存並連線**。
3. 點擊 **將目前旅程上傳至雲端並產生邀請連結**，即可取得形如 `?trip=tabi-xxxxxxxx` 的專屬網址！

---

## 步驟五：免費部署上線，讓旅伴用手機一起記帳

由於本專案是純靜態網頁（零建置步驟），填妥 `js/config.js` 後可免費部署到以下任一平台：

- **Netlify Drop**：直接把整個專案資料夾拖拉到 [app.netlify.com/drop](https://app.netlify.com/drop) 立即獲得 HTTPS 網址。
- **GitHub Pages**：推送到 GitHub Repository 後，於 Settings → Pages 選擇 `main` 分支根目錄即可上線。
- **Cloudflare Pages / Vercel**：連結 Repository，Build command 留空、Output directory 填 `.` 即可自動發布。

部署完成後，點擊網頁頂部的 **分享旅程** 複製邀請連結貼到 LINE 群組，旅伴點開連結、在頂部選擇「我是誰」，就能開始即時一起記帳囉！
