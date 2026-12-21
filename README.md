# BlurShot Pro — Auto Blur & Pretty Screenshots (Chrome Extension, Manifest V3)

**BlurShot Pro** finds sensitive information on any web page (emails, phone numbers, card / bank account numbers, IP addresses, API keys & tokens, optionally money amounts and your own keywords) and blurs it in one click — then captures the visible tab and turns it into a share-ready screenshot with a rounded card, drop shadow and one of 6 gradient background frames. Copy it to the clipboard or download a PNG.

- 🔒 **100% on-device** — no servers, no analytics, no remote code. Your page text and screenshots never leave the browser.
- ⚡ **Manifest V3, minimal permissions** — `activeTab`, `scripting`, `storage`. No host permissions, no content script on every site.
- 🧩 **One-click auto blur** — from the popup or the in-page mini toolbar.
- 🎯 **Pick & blur** — click any element on the page to blur / unblur it; click a blur box to dismiss it. `Esc` to finish.
- 📸 **Capture & Decorate** — `chrome.tabs.captureVisibleTab` → editor with 6 gradient frames, rounded corners, shadow, padding, manual mosaic / highlight boxes, clipboard copy and PNG download.
- 💎 **Pro (offline license key)** — 2× high-res export, watermark removed, custom keywords / regex saved.
- 🌍 **5 UI languages** — English · 한국어 · Tiếng Việt · 繁體中文 · 日本語 (auto-detected, switchable in the popup / editor).

Repository: <https://github.com/yunitop/blurshot-pro>

---

## 1. Install (Load unpacked)

1. Clone this repository.
2. Open `chrome://extensions` in Chrome (114+).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select this folder (`blurshot-pro/` — the one containing `manifest.json`).
5. Pin **BlurShot Pro** to the toolbar.

## 2. How to use

### Auto blur (one click)
1. Open any web page with sensitive info (email, phone, card/account number, API key…).
2. Click the **BlurShot Pro** toolbar icon (or press `Alt+Shift+B`).
3. Press **Auto Blur: OFF** → it turns **ON** and blurs every detected match on the page instantly.
   - A mini toolbar appears at the bottom-right of the page: **Auto blur ON/OFF**, **Pick**, **Capture**, and a live count.
   - Choose which categories to detect in the popup (Email, Phone, Card number, Bank account, IP address, API key/token, Money amount) and pick **Soft blur** or **Mosaic**.
   - Optional: enable **Money amount** detection.
   - The page is re-scanned automatically as its DOM changes.
4. Press **Pick & blur elements** (popup) or **Pick** (mini toolbar) to enter picking mode:
   - Hover highlights the element; click to add a manual blur; click again (or click its box) to remove it.
   - Click an auto-blur box to dismiss that match.
   - Press `Esc` or **Done** to finish.
5. Press **Capture & Decorate** (popup) or **Capture** (mini toolbar) → the visible tab is captured **with the blur overlays already applied** and opened in the editor.

### Editor
- **Background frame** — Aurora, Sunset, Ocean, Forest, Midnight, Paper.
- **Frame settings** — padding, corner radius, drop shadow.
- **Mark up** — draw extra **Mosaic** (real pixelation) or **Highlight** rectangles on the screenshot, undo / clear.
- **Export** — **Copy image** (clipboard, PNG) or **Download PNG**.
- Free plan exports at 1× with a small “Made with BlurShot Pro” watermark. Pro unlocks **High-res 2×**, removes the watermark, and saves **custom keywords**.

### Pro license key
- Format: `BLUR-XXXX-XXXX-CCCC` (validated offline with a checksum — no network call).
- Popup or editor → **License** → paste a key → **Activate**.
- Generate keys for buyers with:

  ```bash
  node scripts/gen-key.mjs "buyer@email-or-order-id"
  ```

- **Reviewer / demo key:** `BLUR-ERDF-HC3C-A3CB` (do not publish this in the store listing; it is for CWS reviewers and local testing).
- The “Get BlurShot Pro” link points to the Gumroad product page (`src/lib/pro.js` → `PURCHASE_URL`). To verify real Gumroad keys online instead of the offline checksum, add the optional host permission `https://api.gumroad.com/*` and replace `parseKey()` with a call to `https://api.gumroad.com/v2/licenses/verify` (see notes in `src/lib/pro.js`).

## 3. Permissions & privacy

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Temporary access to the current tab **only after you click the extension**. Used to scan page text, draw blur overlays and call `captureVisibleTab`. |
| `scripting` | Injects the detection engine, i18n helper, content script and CSS into the current tab on demand. |
| `storage` | Saves settings, UI language, license key (`chrome.storage.local`) and the latest screenshot for the editor (`chrome.storage.session`, session only). |

- **No host permissions**, no `tabs`, no `downloads`, no `clipboardWrite` — clipboard and file download use standard web APIs from the editor page.
- **No network requests** in runtime code (enforced by a unit test that scans the sources). License validation is offline.
- Full policy in 5 languages: [`privacy.html`](privacy.html).

## 4. Project structure

```
blurshot-pro/
├── manifest.json               MV3 manifest (activeTab, scripting, storage)
├── _locales/{en,ko,vi,zh_TW,ja}/messages.json
├── background/service-worker.js  defaults, capture → storage.session → open editor
├── content/
│   ├── content.js              auto blur overlays, mini toolbar (shadow DOM), picker
│   └── content.css             overlay / mosaic styles
├── popup/                      popup.html · popup.css · popup.js
├── editor/                     editor.html · editor.css · editor.js (canvas composer)
├── src/lib/
│   ├── detect.js               regex/NLP-free detection engine (UMD, unit-tested)
│   ├── i18n.js                 5-language dictionary + apply() (UMD)
│   ├── pro.js                  offline license key checksum (UMD)
│   ├── frames.js               6 gradient frames + canvas painter
│   └── editor-core.js          layout / pointer-mapping geometry
├── icons/                      icon16/48/128.png (+ 512 preview)
├── privacy.html                privacy policy (EN·KO·VI·ZH-TW·JA)
├── STORE_LISTING.md            Chrome Web Store submission copy + disclosures
├── tests/                      node:test unit tests + Playwright e2e (load-extension)
├── scripts/                    make_icons.py · gen-key.mjs · build-zip.mjs
└── store/                      store screenshot assets
```

## 5. Development & verification

Requirements: Node 20+, Python 3 (Pillow for icons), Chrome/Chromium for e2e.

```bash
# Unit tests (detection regexes, i18n parity, license keys, frames, editor geometry, manifest)
npm test

# Build the Chrome Web Store ZIP → ../downloads/blurshot-pro-v1.0.0.zip
npm run build:zip

# Regenerate icons
npm run icons

# Generate a Pro key
npm run gen-key -- "order-12345"
```

### End-to-end test (real Chrome + `--load-extension`)

`tests/e2e/run-ext-tests.mjs` uses `playwright-core` to launch Chrome headless with the unpacked extension (`--load-extension`), grants `activeTab` by triggering the extension action through the CDP `Extensions.triggerAction` command, then:

1. Opens a local test page containing emails, Korean/Vietnamese/international phone numbers, card & bank account numbers, IPs, API keys and an amount.
2. Enables auto blur through the real popup page → verifies blur overlay boxes appear on the sensitive items (and not on clean text), screenshots the page with overlays.
3. Tests the picker: clicks an element to add a manual blur, clicks again to remove, clicks an auto box to dismiss it, presses `Esc`.
4. Captures the visible tab via the background service worker (`captureVisibleTab`) → editor tab opens → renders with a gradient frame → verifies the canvas, adds a mosaic mark, toggles frame, activates Pro with a generated key, exports 2×.
5. Collects console errors / uncaught exceptions from every page and asserts **0 errors**.

```bash
# On this machine Chrome needs the bundled sysroot libs and headless flags:
export LD_LIBRARY_PATH=/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tools/sysroot/lib/x86_64-linux-gnu
export PATH=/workspace/.tools/node-v20.18.1-linux-x64/bin:$PATH
CHROME_PATH=/workspace/.tools/chrome/chrome-linux64/chrome PW_CORE=/workspace/.tools/pw/node_modules/playwright-core/index.mjs \
  npm run test:e2e
```

Environment overrides: `CHROME_PATH` (Chrome binary), `PW_CORE` (`playwright-core` entry), `HEADFUL=1` (disable `--single-process` / headless flags), `E2E_SHOTS_DIR` (where to save screenshots, default `../downloads/`).

## 6. Localization

All UI strings live in `src/lib/i18n.js` (same keys in EN · KO · VI · 繁體中文 · JA — a unit test enforces key parity and placeholder parity). Manifest name/description are localized in `_locales/`. The UI language defaults to `chrome.i18n.getUILanguage()` and can be switched from the language dropdown in the popup or editor; it is stored in `chrome.storage.local.uiLang`.

## 7. Design notes & limitations

- **Blur overlays are DOM overlays** (`position: fixed`, `backdrop-filter: blur(...)`), so they stay crisp on scroll/resize and are captured by `captureVisibleTab` as you see them. They are not baked into the page's own content.
- `captureVisibleTab` captures the **visible viewport** only (Chrome API limit).
- Detection is pattern-based (regex + Luhn + digit-count validation), tuned for Korean, Vietnamese and international formats. Password fields are skipped; text inputs whose value matches a pattern are blurred as a whole field.
- Picking works on page elements; inside cross-origin iframes the iframe element itself is blurred.
- The license check is an **offline checksum** (no server, per the “zero server cost” requirement). It is a deterrent, not cryptographic DRM; switch to Gumroad’s `/v2/licenses/verify` for server-side verification when desired.
- Editor fonts fall back to the user’s system fonts (Pretendard → system UI → Noto).

## 8. Chrome Web Store publishing checklist

- [ ] `npm test` and `npm run test:e2e` pass (0 console errors).
- [ ] `npm run build:zip` → upload `downloads/blurshot-pro-v1.0.0.zip` as a new item (see `STORE_LISTING.md` for copy, permission justifications and data disclosures).
- [ ] Host `privacy.html` at a public URL (e.g. `https://yunitop.github.io/blurshot-pro/privacy.html` via GitHub Pages) and paste it into the Privacy policy URL field.
- [ ] Upload screenshots (1280×800) from `downloads/blurshot-pro-*.png`.
- [ ] Set the Gumroad product URL in `src/lib/pro.js` (currently a placeholder) and in the listing.
- [ ] Fill in the reviewer test instructions (include the demo Pro key).

## License

Proprietary — © 2026 DESIGNGAGE (Jino). All rights reserved. See [`LICENSE`](LICENSE).
