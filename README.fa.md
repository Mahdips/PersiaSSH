<div dir="rtl">

<p align="center">
  <img src="build/icons/icon.svg" alt="لوگوی PersiaSSH" width="88" height="88" />
</p>

# PersiaSSH

<p align="center">
  <strong>کلاینت دسکتاپ SSH و SFTP با رابط فارسی راست‌چین (و انگلیسی)، پشتیبانی پراکسی SOCKS5/HTTP به‌ازای هر سرور و تونل SSH برای ویندوز و لینوکس.</strong>
</p>

<p align="center">
  <a href="https://github.com/Mahdips/PersiaSSH/releases/latest"><img src="https://img.shields.io/github/v/release/Mahdips/PersiaSSH?label=release&color=2DD4BF" alt="آخرین نسخه" /></a>
  <a href="https://github.com/Mahdips/PersiaSSH/actions/workflows/ci.yml"><img src="https://github.com/Mahdips/PersiaSSH/actions/workflows/ci.yml/badge.svg" alt="وضعیت CI" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-172235" alt="پلتفرم: ویندوز و لینوکس" />
  <img src="https://img.shields.io/badge/UI-Persian%20RTL%20%7C%20English-0F766E" alt="رابط کاربری: فارسی راست‌چین و انگلیسی" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="لایسنس MIT" /></a>
</p>

<p align="center">
  <a href="https://github.com/Mahdips/PersiaSSH/releases/latest">دانلود</a> •
  <a href="README.md">English</a> •
  <a href="#امکانات">امکانات</a> •
  <a href="#نصب">نصب</a> •
  <a href="#میانبرهای-صفحهکلید">میانبرها</a> •
  <a href="SECURITY.md">امنیت</a> •
  <a href="CHANGELOG.md">تغییرات</a>
</p>

---

<p align="center">
  <img src="docs/assets/main-window.png" alt="صفحه اصلی PersiaSSH نسخه ۱.۰ با تم فیروزه‌ای تیره، فونت محلی Vazirmatn، گروه‌بندی سرورها و لوگوی برنامه" width="860" />
  <br />
  <sub>صفحه اصلی با تم پیش‌فرض فیروزه‌ای تیره، فونت محلی Vazirmatn و گروه‌بندی سرورها</sub>
</p>

## چرا PersiaSSH؟

اتصال به سرورهای SSH از طریق پراکسی محلی (مانند SOCKS5 یا HTTP CONNECT در V2Ray/Xray) معمولاً نیازمند دستورات پیچیده ترمینال یا کلاینت‌های سنگین بدون پشتیبانی مناسب از فارسی راست‌چین است. PersiaSSH یک کلاینت دسکتاپ متن‌باز بر پایه Electron، `ssh2`، `socks` و `xterm.js` است که اطلاعات حساس را در پردازش اصلی نگه می‌دارد و بدون وابستگی به اینترنت یا CDN خارجی اجرا می‌شود.

```mermaid
flowchart LR
  UI["پردازش رابط کاربری (Renderer)<br/>Sandboxed + contextIsolation<br/>xterm.js + رابط SFTP"]
  IPC["پل امن Preload<br/>(بدون دسترسی به رمزها)"]
  Main["پردازش اصلی (Main)<br/>ssh2 • socks • safeStorage<br/>کلید میزبان TOFU • تونل‌ها"]
  Proxy["پراکسی اختیاری هر سرور<br/>SOCKS4 / SOCKS5 / HTTP CONNECT"]
  Server["سرور مقصد SSH / SFTP"]

  UI <-->|IPC محدود| IPC
  IPC <--> Main
  Main -->|اتصال از طریق پراکسی| Proxy
  Proxy --> Server
  Main -->|اتصال مستقیم| Server
```

## امکانات

- **پراکسی جداگانه برای هر سرور:** اتصال مستقیم یا از طریق SOCKS4، SOCKS5 (با نام کاربری و رمز عبور) و HTTP CONNECT (با Basic Auth) به‌صورت مستقل برای هر سرور.
- **ترمینال چندتبه با جستجو و دستورات آماده:** اجرای هم‌زمان چند نشست در `xterm.js`، جستجو در خروجی ترمینال (`Ctrl+Shift+F`) و درج دستورات آماده (`Ctrl+Shift+I`) بدون اجرای خودکار Enter.
- **مدیریت فایل SFTP و ویرایشگر امن فایل راه‌دور:** مرور فایل، آپلود بازگشتی با Drag & Drop، صف انتقال با حداکثر ۲ انتقال هم‌زمان (لغو/تلاش مجدد) و ویرایش فایل راه‌دور با تشخیص تداخل (`mtime` + `SHA-256`).
- **تونل SSH (Port Forwarding):** پشتیبانی از تونل‌های Local (`-L`)، Remote (`-R`) و Dynamic SOCKS5 (`-D`) با پیش‌فرض ایمن `127.0.0.1` و نمایش آمار اتصال زنده.
- **تأیید کلید میزبان (TOFU) و مدیریت کلید خصوصی SSH:** نمایش اثر انگشت `SHA256` در اولین اتصال، هشدار مسدودکننده هنگام تغییر کلید میزبان (`known_hosts.json`) و نگهداری کلیدهای خصوصی (از جمله کلیدهای رمزدار با passphrase) در حافظه پردازش اصلی بدون ارسال به renderer.
- **ذخیره‌سازی رمزنگاری‌شده و پشتیبان قابل حمل:** رمزنگاری اطلاعات با `AES-256-GCM` از طریق کلید سیستم‌عامل (`safeStorage`) یا رمز اصلی (`scrypt` Master Password) در نبود keyring، همراه با خروجی/ورودی رمزنگاری‌شده سرورها.
- **رابط دوزبانه RTL/LTR و ۸ تم:** تغییر آنی بین فارسی (راست‌چین) و انگلیسی (چپ‌چین) با فونت محلی `Vazirmatn`، گروه‌بندی و جستجوی سریع سرورها، و ۸ تم هماهنگ برای رابط و ترمینال (`Firouzeh Dark`، `Firouzeh Light`، `Midnight`، `Dim`، `Light`، `Dracula`، `Solarized Dark`، `Gruvbox Dark`).

<details>
<summary>تصاویر بیشتر (فرم سرور، تونل‌ها و تنظیمات)</summary>

<p align="center">
  <img src="docs/assets/server-modal-tunnels.png" alt="پنجره افزودن و ویرایش سرور و تنظیمات تونل SSH" width="780" />
  <br />
  <sub>فرم سرور و تنظیمات Port Forwarding محلی، راه‌دور و SOCKS5</sub>
</p>

<p align="center">
  <img src="docs/assets/settings-modal.png" alt="پنجره تنظیمات تم، فونت، اندازه متن و زبان فارسی یا انگلیسی" width="780" />
  <br />
  <sub>تنظیمات ظاهر، زبان (فارسی RTL / انگلیسی LTR) و ترجیحات ترمینال</sub>
</p>

</details>

## شروع سریع

### روش ۱: نصب بسته آماده

فایل مناسب سیستم‌عامل خود را از [صفحه Releases](https://github.com/Mahdips/PersiaSSH/releases/latest) دانلود و نصب کنید (جزئیات در بخش [نصب](#نصب)).

### روش ۲: اجرا از کد منبع

پیش‌نیاز: [Node.js](https://nodejs.org) نسخه ۲۰ یا بالاتر.

```bash
git clone https://github.com/Mahdips/PersiaSSH.git
cd PersiaSSH
npm install
npm start
```

نتیجه مورد انتظار: دستور `npm install` فایل‌های محلی `xterm.js` و لوگوی برنامه را از طریق `postinstall` آماده می‌کند و `npm start` پنجره دسکتاپ PersiaSSH را باز می‌کند.

## نصب

### بسته‌های آماده (ویندوز و لینوکس x64)

| پلتفرم | نام فایل | نحوه نصب / اجرا |
|---|---|---|
| **ویندوز (نصبی)** | `PersiaSSH-Setup-1.0.0-x64.exe` | اجرای نصب‌کننده NSIS (ساخت میان‌بر منوی استارت و دسکتاپ) |
| **ویندوز (پرتابل)** | `PersiaSSH-Portable-1.0.0-x64.exe` | اجرای مستقیم بدون نیاز به نصب |
| **اوبونتو / دبیان** | `PersiaSSH-1.0.0-amd64.deb` | `sudo apt install ./PersiaSSH-1.0.0-amd64.deb` |
| **لینوکس (AppImage)** | `PersiaSSH-1.0.0-x86_64.AppImage` | `chmod +x PersiaSSH-1.0.0-x86_64.AppImage && ./PersiaSSH-1.0.0-x86_64.AppImage` |

### بررسی صحت فایل (Checksum)

بیلدهای فعلی **امضانشده** هستند. پیش از اجرا، هش فایل دانلودشده را با `SHA256SUMS.txt` موجود در همان Release تطبیق دهید:

```bash
sha256sum -c SHA256SUMS.txt
```

### ساخت بسته‌های نصبی از کد منبع

```bash
npm run dist:linux     # ساخت AppImage و deb در dist/ (لینوکس x64)
npm run dist:win       # ساخت NSIS Setup و Portable exe در dist/ (ویندوز x64)
npm run dist:portable  # ساخت فقط نسخه Portable ویندوز x64
```

## راهنمای استفاده

### ۱. افزودن سرور با پراکسی
1. روی **سرور جدید** کلیک کنید (`Ctrl+N`، یا `Ctrl+Shift+N` هنگام تایپ در ترمینال).
2. آدرس سرور، پورت، نام کاربری و رمز عبور یا کلید خصوصی SSH (انتخاب از دیسک یا کشف از `~/.ssh`) را وارد کنید.
3. در تب **پراکسی** نوع `SOCKS5`، `SOCKS4` یا `HTTP CONNECT` (مثلاً `127.0.0.1:10808`) را تنظیم کنید.
4. ذخیره کرده و در نوار کناری روی سرور کلیک کنید. در اولین اتصال، اثر انگشت `SHA256` کلید میزبان را بررسی و تأیید کنید.

### ۲. تنظیم تونل SSH (Port Forwarding)
سرور مورد نظر را ویرایش کنید، به تب **تونل‌ها** بروید و قانون Local (`-L`)، Remote (`-R`) یا Dynamic SOCKS5 (`-D`) اضافه کنید. تونل‌ها به‌صورت پیش‌فرض روی `127.0.0.1` باز می‌شوند و همراه نشست فعال می‌گردند.

### ۳. کار با SFTP و ویرایش امن فایل راه‌دور
از روی تب متصل، دکمه **فایل‌ها** را بزنید تا پنجره مستقل SFTP باز شود. با کلیک روی **ویرایش** یک نسخه موقت خصوصی (`0700`/`0600` در لینوکس) ساخته می‌شود و هنگام ذخیره روی سرور، تداخل با `mtime` و `SHA-256` بررسی می‌گردد.

### ۴. تغییر زبان، تم و پشتیبان‌گیری رمزنگاری‌شده
- در **تنظیمات** (`Ctrl+,`) می‌توانید زبان (فارسی RTL / انگلیسی LTR)، هر یک از ۸ تم و کلیدهای میزبان ذخیره‌شده را مدیریت کنید.
- با دکمه **پشتیبان** در نوار کناری می‌توانید از سرورها خروجی رمزنگاری‌شده (`scrypt` + `AES-256-GCM`) بگیرید یا بازیابی کنید.

## میانبرهای صفحه‌کلید

میانبرهای داخل ترمینال با `Ctrl+Shift` طراحی شده‌اند تا کلیدهای استاندارد شل مانند `Ctrl+W` (حذف کلمه قبلی)، `Ctrl+T` و `Ctrl+N` مختل نشوند.

| میانبر | عملکرد |
|---|---|
| `Ctrl+Shift+P` | باز کردن پالت دستورات (Command Palette) |
| `Ctrl+,` | باز کردن تنظیمات |
| `Ctrl+Shift+F` | جستجو در خروجی ترمینال فعال |
| `Ctrl+Shift+I` | باز کردن دستورات آماده (Snippets) |
| `Ctrl+N` / `Ctrl+Shift+N` (داخل ترمینال) | افزودن سرور جدید |
| `Ctrl+T` / `Ctrl+Shift+T` (داخل ترمینال) | باز کردن تب ترمینال جدید |
| `Ctrl+Shift+W` | بستن تب ترمینال فعال (با تأیید در نشست متصل) |
| `Ctrl+Shift+C` / `Ctrl+Shift+V` | کپی / چسباندن در ترمینال |
| `Esc` | بستن پنجره یا نوار جستجوی باز |

## ذخیره‌سازی داده‌ها و تنظیمات

PersiaSSH از فایل `.env` استفاده نمی‌کند و تمام فایل‌ها را در مسیر `userData` الکترون نگهداری می‌کند:

- **ویندوز:** `%APPDATA%\persiassh`
- **لینوکس:** `~/.config/persiassh`

| فایل یا تنظیم | مسیر | پیش‌فرض / قالب | کاربرد |
|---|---|---|---|
| `servers.json` | `<userData>/servers.json` | رمزهای رمزنگاری‌شده با AES-256-GCM | فهرست سرورها، گروه‌ها، پراکسی‌ها، تونل‌ها و دستورات آماده |
| `master.key` | `<userData>/master.key` | `safeStorage` یا رمز اصلی `scrypt` | کلید محافظت از کلید رمزنگاری محلی |
| `known_hosts.json` | `<userData>/known_hosts.json` | اثر انگشت `SHA256` | کلیدهای میزبان تأییدشده (TOFU) |
| `ui-prefs.json` | `<userData>/ui-prefs.json` | JSON (`lang`: `fa` یا `en`) | زبان انتخابی رابط کاربری |
| تم انتخابی | `localStorage` (`persiassh-theme`) | `firouzeh-dark` | ۸ تم هماهنگ رابط و ترمینال |
| ویرایش موقت راه‌دور | `<os.tmpdir()>/persiassh-edit/` | پوشه `0700` / فایل `0600` (POSIX) | فایل موقت هنگام ویرایش راه‌دور؛ هنگام خروج پاک می‌شود |
| پیش‌فرض‌های ترمینال | داخلی (`renderer/js/main.js`) | `fontSize: 14`، `scrollback: 5000` | تنظیمات پیش‌فرض `xterm.js` |

## عیب‌یابی

| خطا یا مشکل | علت و راه‌حل |
|---|---|
| خطای `dlopen(): error loading libfuse.so.2` هنگام اجرای AppImage (اوبونتو ۲۴.۰۴+ / ۲۶.۰۴) | بسته `.deb` را نصب کنید (`sudo apt install ./PersiaSSH-1.0.0-amd64.deb`) یا با `APPIMAGE_EXTRACT_AND_RUN=1 ./PersiaSSH-1.0.0-x86_64.AppImage` اجرا کنید. |
| `ECONNREFUSED` روی پراکسی (`127.0.0.1:...`) | پراکسی محلی (مانند V2Ray/Xray) روشن نیست یا روی پورت دیگری گوش می‌دهد. آدرس و پورت پراکسی را بررسی کنید. |
| `ETIMEDOUT` یا `ENOTFOUND` | آدرس سرور، DNS، فایروال یا نیاز به اتصال از طریق پراکسی را بررسی کنید. |
| `All configured authentication methods failed` | نام کاربری، رمز عبور یا passphrase کلید SSH را بررسی کنید و مطمئن شوید سرور آن روش را می‌پذیرد. |
| هشدار تغییر کلید میزبان | کلید میزبان سرور تغییر کرده است (نصب مجدد سرور یا احتمال MITM). پیش از پذیرش، اثر انگشت `SHA256` را با مدیر سرور تطبیق دهید. |
| نبود keyring در لینوکس (`basic_text`) | PersiaSSH به‌صورت خودکار رمز اصلی مبتنی بر `scrypt` درخواست می‌کند تا رمزنگاری فایل `master.key` ضعیف نشود. |
| هشدار Windows SmartScreen هنگام نصب | بیلدها امضانشده هستند؛ هش فایل را با `SHA256SUMS.txt` بررسی کرده و سپس **More info → Run anyway** را بزنید. |

## امنیت و حریم خصوصی

- **چه اطلاعاتی ذخیره می‌شود:** مشخصات سرور و رمزهای رمزنگاری‌شده (`AES-256-GCM`) در `servers.json`، کلید محافظت‌شده در `master.key`، اثر انگشت میزبان‌ها در `known_hosts.json` و زبان رابط در `ui-prefs.json`.
- **چه اطلاعاتی از سیستم خارج می‌شود:** فقط اتصال‌هایی که خودتان به سرورهای SSH/SFTP و پراکسی‌های تنظیم‌شده برقرار می‌کنید. هیچ تله‌متری، آنالیتیکس یا درخواست CDN خارجی ارسال نمی‌شود و فونت `Vazirmatn` و کتابخانه `xterm.js` به‌صورت کاملاً محلی بسته‌بندی شده‌اند.
- **جداسازی پردازش‌ها:** پنجره‌ها با `contextIsolation: true`، `nodeIntegration: false`، `sandbox: true` و CSP سخت‌گیرانه (`connect-src 'none'`) اجرا می‌شوند و رمز عبور، passphrase و کلید خصوصی هرگز به renderer ارسال نمی‌شوند.
- **گزارش آسیب‌پذیری:** برای گزارش خصوصی مشکلات امنیتی، [SECURITY.md](SECURITY.md) را ببینید.

## تست‌ها

```bash
npm run check:syntax
npm run verify:docs
npm test
```

مجموعه تست شامل ۱۰ سوئیت واحد و یکپارچه (`hostkeys`، `store`، `proxy`، `sessions`، `sftp_errors`، `stack`، `sftp`، `ui_ux`، `modules` و `packaging`) با سرورهای mock واقعی `ssh2` و کلیدهای موقت درون‌حافظه‌ای است.

## مشارکت و قدردانی

- برای مشارکت در توسعه، [CONTRIBUTING.md](CONTRIBUTING.md) را ببینید.
- تاریخچه نسخه‌ها در [CHANGELOG.md](CHANGELOG.md) ثبت شده است.
- ساخته‌شده با [Electron](https://www.electronjs.org)، [ssh2](https://github.com/mscdex/ssh2)، [socks](https://github.com/JoshGlazebrook/socks)، [xterm.js](https://xtermjs.org) و فونت [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (لایسنس SIL OFL).

## لایسنس

این پروژه تحت لایسنس [MIT](LICENSE) منتشر شده است.

</div>
