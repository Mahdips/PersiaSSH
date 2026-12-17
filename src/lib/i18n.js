'use strict';

const MESSAGES = {
  fa: {
    appTitle: 'PersiaSSH',
    connected: 'متصل شد',
    disconnected: 'قطع شد',
    connecting: 'در حال اتصال...',
    reconnecting: 'در حال تلاش برای اتصال مجدد...',
    authFailed: 'احراز هویت ناموفق بود. نام کاربری، رمز عبور یا کلید خصوصی را بررسی کنید.',
    hostKeyRejected: 'اتصال به دلیل رد کردن کلید میزبان لغو شد.',
    hostKeyChanged: 'هشدار امنیتی: کلید میزبان سرور تغییر کرده است!',
    connRefused: 'اتصال رد شد (ECONNREFUSED). آدرس، پورت یا اجرای پراکسی را بررسی کنید.',
    connTimeout: 'زمان اتصال به پایان رسید (ETIMEDOUT).',
    hostNotFound: 'آدرس سرور یا پراکسی پیدا نشد (ENOTFOUND).',
    proxyAuthFailed: 'احراز هویت پراکسی ناموفق بود.',
    proxyError: 'خطا در اتصال از طریق پراکسی',
    permDenied: 'دسترسی مجاز نیست (Permission Denied).',
    notFound: 'فایل یا مسیر مورد نظر پیدا نشد.',
    noSpace: 'فضای کافی روی دیسک وجود ندارد.',
    conflictDetected: 'تداخل تشخیص داده شد: فایل روی سرور تغییر کرده است.',
    masterPassRequired: 'تنظیم رمز اصلی (Master Password) برای رمزنگاری امن لازم است.',
    masterPassWrong: 'رمز اصلی نادرست است.',
    invalidBackupPass: 'رمز فایل پشتیبان نادرست است یا فایل خراب است.',
    tunnelActive: 'تونل فعال شد',
    tunnelStopped: 'تونل متوقف شد',
    tunnelError: 'خطا در راه‌اندازی تونل',
    sftpUnavailable: 'زیرسیستم SFTP روی این سرور در دسترس نیست.',
    sessionClosed: 'نشست بسته شد.',
  },
  en: {
    appTitle: 'PersiaSSH',
    connected: 'Connected',
    disconnected: 'Disconnected',
    connecting: 'Connecting...',
    reconnecting: 'Reconnecting...',
    authFailed: 'Authentication failed. Check your username, password, or SSH private key.',
    hostKeyRejected: 'Connection aborted because the host key was rejected.',
    hostKeyChanged: 'Security warning: the remote server host key has changed!',
    connRefused: 'Connection refused (ECONNREFUSED). Check the host, port, or local proxy.',
    connTimeout: 'Connection timed out (ETIMEDOUT).',
    hostNotFound: 'Host or proxy address could not be resolved (ENOTFOUND).',
    proxyAuthFailed: 'Proxy authentication failed.',
    proxyError: 'Proxy connection error',
    permDenied: 'Permission denied.',
    notFound: 'File or directory not found.',
    noSpace: 'Insufficient disk space.',
    conflictDetected: 'Conflict detected: the remote file changed on the server.',
    masterPassRequired: 'A Master Password is required to encrypt stored credentials safely.',
    masterPassWrong: 'Incorrect Master Password.',
    invalidBackupPass: 'Incorrect backup password or corrupted backup file.',
    tunnelActive: 'Tunnel active',
    tunnelStopped: 'Tunnel stopped',
    tunnelError: 'Failed to start tunnel',
    sftpUnavailable: 'SFTP subsystem is unavailable on this server.',
    sessionClosed: 'Session closed.',
  },
};

function normalizeLang(value) {
  return value === 'en' ? 'en' : 'fa';
}

function getMessages(lang) {
  return MESSAGES[normalizeLang(lang)];
}

function t(lang, key, vars) {
  const dict = MESSAGES[normalizeLang(lang)];
  let text = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
  if (vars && typeof vars === 'object') {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

function formatConnectionError(err, lang = 'fa') {
  if (!err) return t(lang, 'proxyError');
  const code = err.code || '';
  const msg = String(err.message || err);
  if (code === 'ECONNREFUSED' || /ECONNREFUSED/i.test(msg)) return t(lang, 'connRefused');
  if (code === 'ETIMEDOUT' || /timed?\s*out/i.test(msg)) return t(lang, 'connTimeout');
  if (code === 'ENOTFOUND' || /ENOTFOUND/i.test(msg)) return t(lang, 'hostNotFound');
  if (code === 'PROXY_AUTH_FAILED') return t(lang, 'proxyAuthFailed');
  if (/All configured authentication methods failed|authentication/i.test(msg)) {
    return t(lang, 'authFailed');
  }
  if (/permission denied|EACCES/i.test(msg)) return t(lang, 'permDenied');
  if (/no such file|ENOENT/i.test(msg)) return t(lang, 'notFound');
  if (/ENOSPC/i.test(msg)) return t(lang, 'noSpace');
  return msg;
}

module.exports = {
  MESSAGES,
  normalizeLang,
  getMessages,
  t,
  formatConnectionError,
};
