# 需求洞察與產品交付簡報 — EuroUBL 16931（2026-12-23）

## 1. 實時市場痛點與需求洞察（Phase 1）
- **痛點主題**：**歐洲 2027 年 1 月 1 日德國 B2B 電子發票強制令（XRechnung 3.0 / EN 16931）倒數 9 天與比利時／歐盟 Peppol BIS 3.0 技術落地痛點**。
- **全網實時信號來源（2026-12）**：
  - **Reddit（r/SaaS、r/Entrepreneur、r/micro_saas、r/SideProject）**：創辦人與開發者面臨「PDF 發票不再合規」的硬期限（比利時 2026 已強制 Peppol、德國 2027-01-01 起年營收逾 €800k 企業強制開立 XRechnung/ZUGFeRD、法國 SME 接續上線）。技術社群最頻繁卡關的兩大地雷為：**1) Stripe／JS 浮點數計算造成 1 分錢誤差觸發 EN 16931 `BR-CO-15` 退件**；**2) 一般金流 JSON 缺少德國 CIUS 必填欄位（`BR-DE-15` Leitweg-ID、`BR-DE-2` 賣方聯絡人、`BR-DE-1` SEPA IBAN）與 Peppol EAS 電子地址**。
  - **Hacker News（2026-12）**：開發者熱議從非結構化 PDF 轉向 Peppol BIS / UBL XML 基礎設施的高摩擦成本，強烈偏好免上傳敏感發票、純瀏覽器本地運作的預檢與轉換工具。
- **需求強度分析**：**極高（9 天後正式生效的法定剛需＋高客單歐洲 B2B SaaS 切入點）**。

## 2. 產品定義與白名單資產複用（Phase 2）
- **產品名稱**：**EuroUBL 16931**（EN 16931 / XRechnung 3.0 / Peppol BIS 3.0 Validator, Stripe-to-UBL 2.1 XML Converter & GoBD SHA-256 Archiver）
- **複用的白名單資產（僅唯讀參考 `E:\longrunB2B`）**：
  - `modern-migrated-app/backend/src/domain/money.ts`：複用純整數分與基點稅率演算法（`toCents`、`centsToAmountString`、`vatRateBps`），根除 `BR-CO-15` 一分錢浮點誤差。
  - `migration-engine-skills/rules/ast-detection-rules.json`：複用聲明式權重規則結構，建置 10 條 EN 16931 / XRechnung / Peppol 預檢規則（`rules/en16931-rules.json`）。
  - `modern-migrated-app/backend/src/services/audit-service.ts`：複用 `GENESIS -> prev_hash -> entry_hash` 順序 SHA-256 雜湊鏈，轉化為德國 GoBD 10 年不可竄改發票歸檔證據鏈。
  - `modern-migrated-app/frontend/src/index.css`：複用 `#090d16` 深色企業介面與 `.tabular-nums` 財務數字對齊樣式。
- **自動化測試驗證**：`node --test tests/euroubl.test.mjs` **3/3 全部通過（0 失敗）**，涵蓋多行 19% VAT 零誤差計算、破損 Stripe JSON 檢出與一鍵修復至 `100/100` 合規 XRechnung 3.0 XML、GoBD 雜湊鏈竄改偵測。

## 3. 雲端交付連結（不使用 Vercel）
- **GitHub Pages 線上可互動 Demo**：https://choisaigem-star.github.io/euroubl-16931/
- **GitHub 完整開源倉庫**：https://github.com/choisaigem-star/euroubl-16931

## 4. 目標客戶觸達（12h 配額 3 / 3）
1. **Invopop**（`info@invopop.com`）：開源 GOBL 與歐盟電子發票 API 平台（XRechnung / Factur-X / Peppol / KSeF），與瀏覽器端零誤差預檢及 Stripe-to-UBL 轉換高度契合。
2. **Storecove**（`apisupport@storecove.com`）：領先的開發者優先 Peppol Access Point 與 EN 16931 電子發票 API，與 `BR-CO-15` 零誤差預檢及 EAS 驗證高度互補。
3. **e-invoice.be**（`hello@e-invoice.be`）：比利時 2026 Peppol BIS 3.0 電子發票平台，內建比利時 21% VAT / `0208` KBO Peppol 預設範本可直接體驗。
