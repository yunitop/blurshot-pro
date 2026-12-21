/*!
 * BlurShot Pro — sensitive information detection engine
 * 100% local. No network calls. Works in the browser (window.BlurShotDetect) and Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BlurShotDetect = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TYPES = ['apiKey', 'email', 'card', 'account', 'ip', 'phone', 'amount', 'custom'];

  // Higher number wins when two candidates overlap.
  var PRIORITY = {
    custom: 100,
    apiKey: 90,
    email: 80,
    card: 70,
    phone: 65,
    account: 60,
    ip: 50,
    amount: 30
  };

  var DEFAULTS = {
    email: true,
    phone: true,
    card: true,
    account: true,
    ip: true,
    apiKey: true,
    amount: false,
    customKeywords: []
  };

  var BOOL_KEYS = ['email', 'phone', 'card', 'account', 'ip', 'apiKey', 'amount'];

  function normalizeSettings(s) {
    var out = {
      email: DEFAULTS.email,
      phone: DEFAULTS.phone,
      card: DEFAULTS.card,
      account: DEFAULTS.account,
      ip: DEFAULTS.ip,
      apiKey: DEFAULTS.apiKey,
      amount: DEFAULTS.amount,
      customKeywords: []
    };
    if (s && typeof s === 'object') {
      for (var i = 0; i < BOOL_KEYS.length; i++) {
        var k = BOOL_KEYS[i];
        if (typeof s[k] === 'boolean') out[k] = s[k];
      }
      if (Array.isArray(s.customKeywords)) {
        out.customKeywords = s.customKeywords
          .filter(function (x) { return typeof x === 'string' && x.trim().length > 0; })
          .map(function (x) { return x.trim(); });
      }
    }
    return out;
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* ------------------------------------------------------------------ *
   *  Patterns
   * ------------------------------------------------------------------ */

  var EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}\b/g;

  var API_KEY_RES = [
    /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g,                 // OpenAI
    /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,                       // Anthropic
    /\bAKIA[0-9A-Z]{16}\b/g,                                // AWS access key
    /\bASIA[0-9A-Z]{16}\b/g,                                // AWS temporary access key
    /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,                      // GitHub token
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,                    // GitHub fine-grained token
    /\bAIza[0-9A-Za-z_-]{35}\b/g,                           // Google API key
    /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,                    // Slack token
    /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,     // Stripe key
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, // JWT
    /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/g,                 // Bearer token
    /\b(?:api[_-]?key|apikey|secret[_-]?key|access[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|refresh[_-]?token|webhook[_-]?secret)\b\s*[:=]\s*["']?[A-Za-z0-9_\-.\/+]{8,}["']?/gi,
    /\b(?:password|passwd|pwd)\b\s*[:=]\s*["']?[^\s"']{6,}["']?/gi
  ];

  // Phone candidates. Every candidate is validated by digit count in addPhone().
  var PHONE_RES = [
    // international (+82 10-1234-5678, +1 415-555-0123, +84 90 123 4567, +44 20 7946 0958)
    { re: /(?<![\w+])\+\d{1,3}[\s.-]?(?:\(?\d{1,4}\)?[\s.-]?){2,5}\d{2,4}(?!\d)/g, min: 8, max: 15 },
    // Korea mobile (010-1234-5678, 01012345678, 011-123-4567)
    { re: /(?<!\d)01[016789][ -.]?\d{3,4}[ -.]?\d{4}(?!\d)/g, min: 10, max: 11 },
    // Korea landline (02-123-4567, 02-1234-5678, 031-123-4567, 031-1234-5678)
    { re: /(?<!\d)0(?:2|[3-6]\d)[ -.]?\d{3,4}[ -.]?\d{4}(?!\d)/g, min: 9, max: 11 },
    // Vietnam mobile (0901234567, 091 234 5678, 0912 345 678, 038 765 4321)
    { re: /(?<!\d)0(?:3[2-9]|5[25689]|7[06-9]|8[1-9]|9\d)\d?[ -.]?\d{3}[ -.]?\d{3,4}(?!\d)/g, min: 10, max: 11 },
    // Vietnam landline (028 3822 1234, 024 3822 1234, 02-3822-1234)
    { re: /(?<!\d)0(?:2\d|24|28)[ -.]?\d{4}[ -.]?\d{4}(?!\d)/g, min: 10, max: 11 },
    // US style (415) 555-0123
    { re: /(?<!\d)\(\d{3}\)\s?\d{3}[-.\s]\d{4}(?!\d)/g, min: 10, max: 10 }
  ];

  var IPV4_RE = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\d.])/g;
  var IPV6_RE = /(?<![0-9A-Fa-f:])(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}(?![0-9A-Fa-f:])/g;

  // Numbers with spaces / hyphens, or bare runs of 10-19 digits.
  var NUMBER_SEQ_RE = /(?<![+\dA-Za-z])(?:\d{1,6}(?:[ -]\d{1,8}){1,4}|\d{10,19})(?![\dA-Za-z])/g;

  // Bank account numbers written right after an account keyword (covers bare digits).
  var ACCOUNT_CONTEXT_RE = /(?:account(?:\s*(?:no\.?|number|#))?|a\/c|acct\.?|số tài khoản|stk|tài khoản|계좌\s*번호|계좌번호|계좌|입금\s*계좌|口座\s*番号|口座番号|口座|账户|账号|帳戶|帳號)[^\d\n]{0,14}(\d[\d -]{7,22}\d)/gi;

  var AMOUNT_RES = [
    // Korean won
    /(?:₩|KRW)\s?\d{1,3}(?:,\d{3})+(?:\.\d+)?/g,
    /\d{1,3}(?:,\d{3})+(?:\.\d+)?\s?(?:원|KRW|₩)/g,
    /\d+(?:\.\d+)?\s?(?:만\s?원|천\s?원|억\s?원|만\s?달러)/g,
    // US dollar
    /(?:US\$|\$|USD)\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?/g,
    /\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?\s?(?:USD|달러)/g,
    // Vietnamese dong
    /(?:₫|VND)\s?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?/g,
    /\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?\s?(?:₫|đ|VND|동|越南盾)/g,
    // Euro
    /(?:€|EUR)\s?\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?/g,
    /\d{1,3}(?:,\d{3})*(?:\.\d+)?\s?(?:EUR|유로)/g,
    // Yen / Yuan
    /(?:¥|￥|JPY|CNY)\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?/g,
    /\d{1,3}(?:,\d{3})*(?:\.\d+)?\s?(?:JPY|엔|円|元|위안)/g
  ];

  /* ------------------------------------------------------------------ *
   *  Helpers
   * ------------------------------------------------------------------ */

  function luhnCheck(digits) {
    if (!/^\d+$/.test(digits)) return false;
    var sum = 0;
    var alt = false;
    for (var i = digits.length - 1; i >= 0; i--) {
      var n = digits.charCodeAt(i) - 48;
      if (alt) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }

  function looksLikeDate(raw) {
    var m = String(raw).trim().match(/^((?:19|20)\d{2})[-. ](\d{1,2})[-. ](\d{1,2})$/);
    if (!m) return false;
    var mm = +m[2];
    var dd = +m[3];
    return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31;
  }

  /**
   * Decide whether a digit sequence is a card number or a bank account number.
   * Returns 'card' | 'account' | null.
   */
  function classifyNumber(raw) {
    var digits = String(raw).replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 19) return null;
    if (/^(\d)\1+$/.test(digits)) return null;
    if (looksLikeDate(raw)) return null;

    var groups = String(raw).trim().split(/[ -]+/);
    if (groups.length > 5) return null;
    if (groups.length > 1) {
      for (var i = 0; i < groups.length; i++) {
        if (groups[i].length > 8) return null;
      }
    }
    var hasSep = groups.length > 1;

    if (digits.length >= 13 && digits.length <= 19 && luhnCheck(digits)) {
      // 15-digit Amex must start with 34/37
      if (digits.length === 15 && !/^3[47]/.test(digits)) return 'account';
      return 'card';
    }
    if (hasSep && digits.length >= 10 && digits.length <= 16) return 'account';
    if (!hasSep && digits.length >= 12 && digits.length <= 16) return 'account';
    return null;
  }

  function customRegex(kw) {
    if (kw.length >= 3 && kw.charAt(0) === '/') {
      var m = kw.match(/^\/(.+)\/([gimsuy]*)$/);
      if (m) {
        var flags = m[2].indexOf('g') === -1 ? m[2] + 'g' : m[2];
        try {
          return new RegExp(m[1], flags);
        } catch (e) {
          return null;
        }
      }
    }
    return new RegExp(escapeRegex(kw), 'gi');
  }

  function isValidEmail(s) {
    var at = s.indexOf('@');
    if (at < 1 || at > 64) return false;
    var local = s.slice(0, at);
    if (local.charAt(0) === '.' || local.charAt(local.length - 1) === '.' || local.indexOf('..') !== -1) return false;
    return s.length <= 254;
  }

  function collect(re, text, out, type) {
    re.lastIndex = 0;
    var m;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      out.push({ type: type, index: m.index, length: m[0].length, text: m[0] });
    }
  }

  function countDigits(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 48 && c <= 57) n++;
    }
    return n;
  }

  /* ------------------------------------------------------------------ *
   *  Main detection
   * ------------------------------------------------------------------ */

  function detect(text, settings) {
    if (typeof text !== 'string' || text.length < 4) return [];
    var s = normalizeSettings(settings);
    var cands = [];
    var i, m;

    // --- API keys / tokens / secrets
    if (s.apiKey) {
      for (i = 0; i < API_KEY_RES.length; i++) collect(API_KEY_RES[i], text, cands, 'apiKey');
    }

    // --- Email
    if (s.email) {
      EMAIL_RE.lastIndex = 0;
      while ((m = EMAIL_RE.exec(text)) !== null) {
        if (isValidEmail(m[0])) cands.push({ type: 'email', index: m.index, length: m[0].length, text: m[0] });
      }
    }

    // --- Card / account from digit sequences
    if (s.card || s.account) {
      NUMBER_SEQ_RE.lastIndex = 0;
      while ((m = NUMBER_SEQ_RE.exec(text)) !== null) {
        var kind = classifyNumber(m[0]);
        if (kind === 'card' && s.card) cands.push({ type: 'card', index: m.index, length: m[0].length, text: m[0] });
        else if (kind === 'account' && s.account) cands.push({ type: 'account', index: m.index, length: m[0].length, text: m[0] });
      }
    }

    // --- Bank account right after an "account" keyword (bare digits)
    if (s.account) {
      ACCOUNT_CONTEXT_RE.lastIndex = 0;
      while ((m = ACCOUNT_CONTEXT_RE.exec(text)) !== null) {
        var value = m[1];
        var valueStart = m.index + m[0].lastIndexOf(value);
        var dCount = countDigits(value);
        if (dCount >= 8 && dCount <= 19 && !looksLikeDate(value)) {
          cands.push({ type: 'account', index: valueStart, length: value.length, text: value });
        }
      }
    }

    // --- Phone
    if (s.phone) {
      for (i = 0; i < PHONE_RES.length; i++) {
        var p = PHONE_RES[i];
        p.re.lastIndex = 0;
        while ((m = p.re.exec(text)) !== null) {
          var raw = m[0];
          var dc = countDigits(raw);
          if (dc >= p.min && dc <= p.max) {
            cands.push({ type: 'phone', index: m.index, length: raw.length, text: raw });
          }
        }
      }
    }

    // --- IP
    if (s.ip) {
      collect(IPV4_RE, text, cands, 'ip');
      collect(IPV6_RE, text, cands, 'ip');
    }

    // --- Money amount (optional)
    if (s.amount) {
      for (i = 0; i < AMOUNT_RES.length; i++) {
        AMOUNT_RES[i].lastIndex = 0;
        var are = AMOUNT_RES[i];
        while ((m = are.exec(text)) !== null) {
          if (countDigits(m[0]) === 0) continue;
          cands.push({ type: 'amount', index: m.index, length: m[0].length, text: m[0] });
        }
      }
    }

    // --- Custom keywords / regex (Pro)
    if (s.customKeywords.length) {
      for (i = 0; i < s.customKeywords.length; i++) {
        var cre = customRegex(s.customKeywords[i]);
        if (!cre) continue;
        cre.lastIndex = 0;
        while ((m = cre.exec(text)) !== null) {
          if (m[0].length === 0) { cre.lastIndex++; continue; }
          cands.push({ type: 'custom', index: m.index, length: m[0].length, text: m[0] });
          if (!cre.global) break;
        }
      }
    }

    // --- Resolve overlaps: priority first, then longer match
    cands.sort(function (a, b) {
      return (PRIORITY[b.type] - PRIORITY[a.type]) || (b.length - a.length) || (a.index - b.index);
    });
    var accepted = [];
    for (i = 0; i < cands.length; i++) {
      var c = cands[i];
      var overlaps = false;
      for (var j = 0; j < accepted.length; j++) {
        var a = accepted[j];
        if (c.index < a.index + a.length && a.index < c.index + c.length) { overlaps = true; break; }
      }
      if (!overlaps) accepted.push(c);
    }
    accepted.sort(function (a, b) { return a.index - b.index; });
    return accepted.map(function (x) {
      return { type: x.type, index: x.index, length: x.length, text: x.text };
    });
  }

  /** Validate a user-entered custom keyword / /regex/ (used by the popup). */
  function validateCustomKeyword(kw) {
    if (typeof kw !== 'string') return { ok: false, reason: 'empty' };
    var t = kw.trim();
    if (!t) return { ok: false, reason: 'empty' };
    if (t.length < 2) return { ok: false, reason: 'short' };
    if (t.length > 200) return { ok: false, reason: 'long' };
    if (t.charAt(0) === '/') {
      var m = t.match(/^\/(.+)\/([gimsuy]*)$/);
      if (!m) return { ok: false, reason: 'regex' };
      try { new RegExp(m[1], m[2]); } catch (e) { return { ok: false, reason: 'regex' }; }
      return { ok: true, normalized: t };
    }
    return { ok: true, normalized: t };
  }

  return {
    TYPES: TYPES,
    PRIORITY: PRIORITY,
    DEFAULTS: DEFAULTS,
    normalizeSettings: normalizeSettings,
    luhnCheck: luhnCheck,
    looksLikeDate: looksLikeDate,
    classifyNumber: classifyNumber,
    validateCustomKeyword: validateCustomKeyword,
    customRegex: customRegex,
    detect: detect
  };
});
