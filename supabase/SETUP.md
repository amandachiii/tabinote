# Supabase + Google 登入設定指南

本專案已串接你的 Supabase 專案（`https://itlkwmewoqnfmlygdwlf.supabase.co`），並已套用最高安全等級的 **Google 登入（Supabase Auth）＋ 資料庫級 RLS 隔離**。

要讓「使用 Google 帳號登入」正式運作，只需完成以下 **一次性 3 分鐘設定**：

---

## 步驟一：在 Google Cloud Console 建立 OAuth 用戶端

1. 前往 [Google Cloud Console → API 與服務 → 憑證](https://console.cloud.google.com/apis/credentials)。
2. 若尚未設定同意畫面，先到左側 **OAuth 同意畫面（Google Auth Platform）**：
   - 選擇 **外部（External）**，填寫應用程式名稱（如 `旅帳 TabiNote`）與你的聯絡 Email 並儲存。
3. 回到 **憑證（Credentials）** → 點 **＋ 建立憑證** → 選擇 **OAuth 用戶端 ID**：
   - 應用程式類型：**網頁應用程式（Web application）**
   - 名稱：`TabiNote Web`
   - **已授權的 JavaScript 來源（Authorized JavaScript origins）** 新增：
     - `https://amandachiii.github.io`
     - `http://localhost:8123`（本機測試用）
   - **已授權的重新導向 URI（Authorized redirect URIs）** 新增：
     - `https://itlkwmewoqnfmlygdwlf.supabase.co/auth/v1/callback`
4. 按 **建立**，複製產生的 **Client ID** 與 **Client Secret**。

---

## 步驟二：在 Supabase Dashboard 啟用 Google Provider 與 Redirect URLs

1. 打開你的 Supabase 專案後台：[https://supabase.com/dashboard/project/itlkwmewoqnfmlygdwlf/auth/providers](https://supabase.com/dashboard/project/itlkwmewoqnfmlygdwlf/auth/providers)
2. 找到 **Google** → 開啟 **Enable Sign in with Google** → 貼入剛剛的 **Client ID** 與 **Client Secret** → 按 **Save**。
3. 前往左側 **Authentication → URL Configuration**：
   - **Site URL** 填入：`https://amandachiii.github.io/tabinote/`
   - **Redirect URLs** 點 Add URL 加入：
     - `https://amandachiii.github.io/tabinote/**`
     - `http://localhost:8123/**`
   - 按 **Save**！

---

## 完成！安全等級說明
- **未登入者（anon）**：完全無權存取任何資料表（0 權限）。
- **已登入旅伴（authenticated）**：僅能讀寫自己建立或透過邀請碼加入的旅程；換手機登入同一個 Google 帳號會自動載入名下所有雲端旅程。
- **信用卡回饋資料庫級隔離**：每張信用卡綁定 `owner_user_id = auth.uid()`，從 PostgreSQL 資料庫層就阻擋他人讀取，連同團旅伴都無法取得你的信用卡資料與回饋率。
