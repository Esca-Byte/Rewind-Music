const LYRICS_OFFSETS_KEY = "rewind-lyrics-offsets-v1";
const LYRICS_TRANSLATIONS_CACHE_KEY = "rewind-lyrics-translations-v1";

export function readLyricsOffset(trackKey: string): number {
  if (typeof window === "undefined" || !trackKey) return 0;
  try {
    const raw = window.localStorage.getItem(LYRICS_OFFSETS_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const val = map[trackKey];
    return typeof val === "number" && Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

export function writeLyricsOffset(trackKey: string, offsetSeconds: number): void {
  if (typeof window === "undefined" || !trackKey) return;
  try {
    const raw = window.localStorage.getItem(LYRICS_OFFSETS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const rounded = Math.round(offsetSeconds * 100) / 100;
    if (rounded === 0) {
      delete map[trackKey];
    } else {
      map[trackKey] = rounded;
    }
    const trimmed = Object.fromEntries(Object.entries(map).slice(-250));
    window.localStorage.setItem(LYRICS_OFFSETS_KEY, JSON.stringify(trimmed));
  } catch {
    /* optional */
  }
}

export function readCachedLyricsTranslation(cacheKey: string): string[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LYRICS_TRANSLATIONS_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string[]>;
    return Array.isArray(map[cacheKey]) ? map[cacheKey] : null;
  } catch {
    return null;
  }
}

export function writeCachedLyricsTranslation(cacheKey: string, lines: string[]): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.sessionStorage.getItem(LYRICS_TRANSLATIONS_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    const trimmed = Object.fromEntries(Object.entries({ ...map, [cacheKey]: lines }).slice(-40));
    window.sessionStorage.setItem(LYRICS_TRANSLATIONS_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    /* optional */
  }
}

// ---------- Offline Multi-Script Romanization (Korean Hangul, Japanese Kana, Hindi Devanagari, Punjabi Gurmukhi, Cyrillic) ----------

const HANGUL_INITIAL = [
  "g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h",
];
const HANGUL_MEDIAL = [
  "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i",
];
const HANGUL_FINAL = [
  "", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "l", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t",
];

const KANA_MAP: Record<string, string> = {
  "あ": "a", "い": "i", "う": "u", "え": "e", "お": "o", "か": "ka", "き": "ki", "く": "ku", "け": "ke", "こ": "ko",
  "さ": "sa", "し": "shi", "す": "su", "せ": "se", "そ": "so", "た": "ta", "ち": "chi", "つ": "tsu", "て": "te", "と": "to",
  "な": "na", "に": "ni", "ぬ": "nu", "ね": "ne", "の": "no", "は": "ha", "ひ": "hi", "ふ": "fu", "へ": "he", "ほ": "ho",
  "ま": "ma", "み": "mi", "む": "mu", "め": "me", "も": "mo", "や": "ya", "ゆ": "yu", "よ": "yo",
  "ら": "ra", "り": "ri", "る": "ru", "れ": "re", "ろ": "ro", "わ": "wa", "を": "o", "ん": "n",
  "が": "ga", "ぎ": "gi", "ぐ": "gu", "げ": "ge", "ご": "go", "ざ": "za", "じ": "ji", "ず": "zu", "ぜ": "ze", "ぞ": "zo",
  "だ": "da", "ぢ": "ji", "づ": "zu", "で": "de", "ど": "do", "ば": "ba", "び": "bi", "ぶ": "bu", "べ": "be", "ぼ": "bo",
  "ぱ": "pa", "ぴ": "pi", "ぷ": "pu", "ぺ": "pe", "ぽ": "po", "ー": "-",
  "ア": "a", "イ": "i", "ウ": "u", "エ": "e", "オ": "o", "カ": "ka", "キ": "ki", "ク": "ku", "ケ": "ke", "コ": "ko",
  "サ": "sa", "シ": "shi", "ス": "su", "セ": "se", "ソ": "so", "タ": "ta", "チ": "chi", "ツ": "tsu", "テ": "te", "ト": "to",
  "ナ": "na", "ニ": "ni", "ヌ": "nu", "ネ": "ne", "ノ": "no", "ハ": "ha", "ヒ": "hi", "フ": "fu", "ヘ": "he", "ホ": "ho",
  "マ": "ma", "ミ": "mi", "ム": "mu", "メ": "me", "モ": "mo", "ヤ": "ya", "ユ": "yu", "ヨ": "yo",
  "ラ": "ra", "リ": "ri", "ル": "ru", "レ": "re", "ロ": "ro", "ワ": "wa", "ヲ": "o", "ン": "n",
  "ガ": "ga", "ギ": "gi", "グ": "gu", "ゲ": "ge", "ゴ": "go", "ザ": "za", "ジ": "ji", "ズ": "zu", "ゼ": "ze", "ゾ": "zo",
  "ダ": "da", "バ": "ba", "ビ": "bi", "ブ": "bu", "ベ": "be", "ボ": "bo", "パ": "pa", "ピ": "pi", "プ": "pu", "ペ": "pe", "ポ": "po",
};

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v",
  "श": "sh", "ष": "sh", "स": "s", "ह": "h", "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "फ़": "f", "ड़": "r", "ढ़": "rh",
};

const DEVANAGARI_VOWELS: Record<string, string> = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au",
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "्": "", "ं": "n", "ँ": "n", "ः": "h",
};

const GURMUKHI_VOWELS: Record<string, string> = {
  "ਅ": "a", "ਆ": "aa", "ਇ": "i", "ਈ": "ee", "ਉ": "u", "ਊ": "oo", "ਏ": "e", "ਐ": "ai", "ਓ": "o", "ਔ": "au",
  "ੲ": "i", "ੳ": "u", "ੴ": "ik onkar",
};

const GURMUKHI_CONSONANTS: Record<string, string> = {
  "ਕ": "k", "ਖ": "kh", "ਗ": "g", "ਘ": "gh", "ਙ": "ng",
  "ਚ": "ch", "ਛ": "chh", "ਜ": "j", "ਝ": "jh", "ਞ": "ny",
  "ਟ": "t", "ਠ": "th", "ਡ": "d", "ਢ": "dh", "ਣ": "n",
  "ਤ": "t", "ਥ": "th", "ਦ": "d", "ਧ": "dh", "ਨ": "n",
  "ਪ": "p", "ਫ": "ph", "ਬ": "b", "ਭ": "bh", "ਮ": "m",
  "ਯ": "y", "ਰ": "r", "ਲ": "l", "ਵ": "v", "ੜ": "r",
  "ਸ": "s", "ਹ": "h",
  "ਸ਼": "sh", "ਖ਼": "kh", "ਗ਼": "gh", "ਜ਼": "z", "ਫ਼": "f", "ਲ਼": "l",
};

const GURMUKHI_NUKTA_PAIRS: Record<string, string> = {
  "ਸ": "sh", "ਖ": "kh", "ਗ": "gh", "ਜ": "z", "ਫ": "f", "ਲ": "l",
};

const GURMUKHI_MATRAS: Record<string, string> = {
  "ਾ": "aa", "ਿ": "i", "ੀ": "ee", "ੁ": "u", "ੂ": "oo", "ੇ": "e", "ੈ": "ai", "ੋ": "o", "ੌ": "au",
  "੍": "", "ੰ": "n", "ਂ": "n", "ਁ": "n", "ਃ": "h",
};

const CYRILLIC_MAP: Record<string, string> = {
  "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo", "ж": "zh", "з": "z", "и": "i",
  "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t",
  "у": "u", "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch", "ъ": "", "ы": "y", "ь": "",
  "э": "e", "ю": "yu", "я": "ya",
};

/**
 * Checks whether a lyric line contains non-Latin script characters where romanization helps.
 */
export function hasRomanizableScript(text: string): boolean {
  return /[\uAC00-\uD7A3\u3040-\u30FF\u0900-\u097F\u0A00-\u0A7F\u0400-\u04FF]/.test(text);
}

/**
 * Instant offline client-side romanization for Korean Hangul, Japanese Kana, Hindi Devanagari, Punjabi Gurmukhi, and Cyrillic.
 */
export function romanizeLyricLine(input: string): string {
  if (!hasRomanizableScript(input)) return "";
  let out = "";
  const chars = Array.from(input);
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const code = ch.charCodeAt(0);

    // Hangul syllable block (AC00..D7A3)
    if (code >= 0xac00 && code <= 0xd7a3) {
      const sIndex = code - 0xac00;
      const l = Math.floor(sIndex / (21 * 28));
      const v = Math.floor((sIndex % (21 * 28)) / 28);
      const t = sIndex % 28;
      out += (HANGUL_INITIAL[l] || "") + (HANGUL_MEDIAL[v] || "") + (HANGUL_FINAL[t] || "");
      continue;
    }

    if (KANA_MAP[ch]) {
      out += KANA_MAP[ch];
      continue;
    }

    if (DEVANAGARI_VOWELS[ch]) {
      out += DEVANAGARI_VOWELS[ch];
      continue;
    }
    if (DEVANAGARI_CONSONANTS[ch]) {
      const next = chars[i + 1];
      if (next && next in DEVANAGARI_MATRAS) {
        out += DEVANAGARI_CONSONANTS[ch] + DEVANAGARI_MATRAS[next];
        i += 1;
      } else {
        out += DEVANAGARI_CONSONANTS[ch] + (next && next !== " " ? "a" : "");
      }
      continue;
    }
    if (DEVANAGARI_MATRAS[ch] !== undefined) {
      out += DEVANAGARI_MATRAS[ch];
      continue;
    }

    if (GURMUKHI_VOWELS[ch]) {
      out += GURMUKHI_VOWELS[ch];
      continue;
    }
    if (ch === "\u0A71") {
      // Gurmukhi addak geminates the following consonant.
      const next = chars[i + 1];
      const base = next ? GURMUKHI_CONSONANTS[next] : "";
      if (base) out += base[0];
      continue;
    }
    if (GURMUKHI_CONSONANTS[ch]) {
      let base = GURMUKHI_CONSONANTS[ch];
      let nextIdx = i + 1;
      if (chars[nextIdx] === "\u0A3C") {
        base = GURMUKHI_NUKTA_PAIRS[ch] || base;
        nextIdx += 1;
      }
      const next = chars[nextIdx];
      if (next && (next === "\u0A70" || next === "\u0A02" || next === "\u0A01")) {
        out += base + "a" + GURMUKHI_MATRAS[next];
        i = nextIdx;
      } else if (next && next in GURMUKHI_MATRAS) {
        out += base + GURMUKHI_MATRAS[next];
        i = nextIdx;
      } else {
        const nextCode = next ? next.charCodeAt(0) : 0;
        const nextIsGurmukhiBody =
          next === "\u0A71" ||
          (nextCode >= 0x0a15 && nextCode <= 0x0a39) ||
          (nextCode >= 0x0a59 && nextCode <= 0x0a5e);
        out += base + (nextIsGurmukhiBody ? "a" : "");
        i = nextIdx - 1;
      }
      continue;
    }
    if (GURMUKHI_MATRAS[ch] !== undefined) {
      out += GURMUKHI_MATRAS[ch];
      continue;
    }

    const lower = ch.toLowerCase();
    if (CYRILLIC_MAP[lower] !== undefined) {
      const rom = CYRILLIC_MAP[lower];
      out += ch !== lower && rom ? rom[0].toUpperCase() + rom.slice(1) : rom;
      continue;
    }

    out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}
