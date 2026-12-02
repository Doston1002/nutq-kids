/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Standalone backend copy of Uzbek ('uz-UZ') phonetic normalization, intonation profiles,
 * and Gemini AI voice accent policy so `/backend` has zero external dependencies on `/src`.
 */

export const UZBEK_LOCALE = 'uz-UZ' as const;
export const UZBEK_TTS_VOICE_NAME = 'Kore';
export const UZBEK_LIVE_VOICE_NAME = 'Kore';

export type UzbekLocale = typeof UZBEK_LOCALE;

export type UzbekIntonationProfile =
  | 'phoneme'
  | 'syllable'
  | 'word'
  | 'sentence'
  | 'story'
  | 'instruction'
  | 'diagnostic'
  | 'warmup'
  | 'celebration';

const VALID_INTONATION_PROFILES: ReadonlySet<string> = new Set<UzbekIntonationProfile>([
  'phoneme',
  'syllable',
  'word',
  'sentence',
  'story',
  'instruction',
  'diagnostic',
  'warmup',
  'celebration',
]);

export function resolveUzbekIntonation(profile?: string): UzbekIntonationProfile {
  if (profile && VALID_INTONATION_PROFILES.has(profile)) {
    return profile as UzbekIntonationProfile;
  }
  return 'instruction';
}

const INTONATION_DIRECTIVES: Record<UzbekIntonationProfile, string> = {
  phoneme:
    'Logopedic phoneme demonstration intonation: crystal-clear, unhurried, slightly lengthened target consonant articulation with steady pitch and clean release so a child can hear and imitate the exact Uzbek sound.',
  syllable:
    'Rhythmic Uzbek syllable-building intonation: crisp, evenly articulated open syllables with bright, gentle pitch clarity and natural brief breaks between syllables.',
  word:
    'Standard literary Uzbek single-word intonation: clear, warm, natural word-final syllable stress (classic Uzbek oxytonic stress like ol-MA, ra-ke-TA, a-ra-VA) and crisp final consonants.',
  sentence:
    'Natural Uzbek sentence prosody (SOV cadence): smooth phrasing, gentle rising pitch on intermediate clauses, natural stress on the predicate, and calm falling declarative closure.',
  story:
    'Warm, expressive Uzbek children’s storyteller intonation: lively yet soothing narrative melody, gentle rising pitch on questions ("nima boʻldi?"), natural breathing pauses at punctuation, and heartfelt closing warmth.',
  instruction:
    'Friendly Uzbek primary-school speech-therapist guidance: welcoming, encouraging tone with clear rising pitch on questions and easy-to-follow unhurried rhythm.',
  diagnostic:
    'Balanced, neutral Uzbek speech-assessment delivery: steady, crystal-clear articulation with even intonation across options so no answer is unintentionally emphasized.',
  warmup:
    'Calm, rhythmic Uzbek speech warm-up coaching tone: soothing, gentle, encouraging cadence synchronized with breathing and lip-gymnastics exercises.',
  celebration:
    'Joyful, genuinely warm Uzbek encouragement and praise ("Barakalla!", "Ofarin!"): bright, smiling, uplifting pitch contour that celebrates the child’s effort naturally.',
};

export function normalizeUzbekSpeechText(rawText: string): string {
  if (!rawText) return '';

  let text = rawText
    .replace(/[*_#`~]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/([OoGg])['’‘`ʻʼ]/g, '$1ʻ')
    .replace(/([A-Za-z])['’‘`]([A-Za-z])/g, '$1ʼ$2')
    .replace(/\s+/g, ' ')
    .trim();

  if (/^[A-Za-zʻʼ]{1,4}(\s*-\s*[A-Za-zʻʼ]{1,4})+$/.test(text)) {
    text = text.replace(/\s*-\s*/g, ', ');
  }

  return text;
}

export function buildUzbekTtsStyle(
  rate: number = 0.85,
  intonation: UzbekIntonationProfile = 'instruction',
  locale: UzbekLocale = UZBEK_LOCALE,
  targetSound?: string
): string {
  const paceNote =
    rate <= 0.78
      ? 'very slow, deliberate, speech-therapy pacing'
      : rate <= 0.92
      ? 'slightly slow, crystal-clear, unhurried child-friendly pacing'
      : 'natural, warm, articulate conversational pacing';

  const intonationNote = INTONATION_DIRECTIVES[intonation] || INTONATION_DIRECTIVES.instruction;
  const cleanTargetSound = targetSound?.trim().slice(0, 6);
  const soundFocusNote = cleanTargetSound
    ? ` Give extra clean, accurate Uzbek articulation to the target sound "${cleanTargetSound}" whenever it occurs.`
    : '';

  return (
    `Locale: ${locale} (Uzbek — Uzbekistan). Native Uzbek female primary-school speech therapist from Tashkent speaking pure literary Uzbek (Oʻzbek adabiy tili) with 100% authentic native Uzbek accent and prosody — strictly zero Russian, English, or Turkish accent. ` +
    `Articulate Uzbek phonemes distinctly: open rounded 'oʻ', voiced uvular 'gʻ', voiceless uvular 'q', uvular fricative 'x', glottal 'h', velar 'ng', crisp alveolar rolled 'r', clear 'sh' and 'ch'. ` +
    `${intonationNote}${soundFocusNote} Pace: ${paceNote}. Read ONLY the exact Uzbek text provided without adding extra words.`
  );
}

export const UZBEK_LIVE_SYSTEM_INSTRUCTION =
  "Lokalizatsiya: uz-UZ (Oʻzbekiston, oʻzbek adabiy tili). " +
  "Siz 'Notiq-Kids' bolalar nutqini rivojlantirish platformasining ona tili oʻzbek boʻlgan mehribon bolalar logoped ustozisiz (Toshkent adabiy talaffuzi). " +
  "TALAFFUZ, AKSENT VA INTONATSIYA QOIDALARI (QAT'IY):\n" +
  "1. Faqat oʻzbekcha, lotin yozuvidagi sof oʻzbek adabiy tilida (uz-UZ) javob bering; saqlangan imloni tabiiy oʻzbekcha talaffuz qiling. Hech qachon ruscha, inglizcha yoki turkcha aksent va urgʻuga oʻtib ketmang.\n" +
  "2. Oʻzbek tiliga xos tovushlarni nihoyatda tiniq va toʻgʻri talaffuz qiling: 'oʻ' (lablangan ochiq), 'gʻ' (chuqur jarangli), 'q' (chuqur til orqa), 'x' va 'h' farqi, 'ng' burun tovushi, jarangli 'r', shuningdek 'sh' va 'ch' tovushlari.\n" +
  "3. Oʻzbek tilining tabiiy soʻz oxiridagi urgʻusiga (masalan: ra-ke-TA, a-ra-VA, ba-ra-kal-LA), darak gaplarda sokin pasayuvchi va soʻroq gaplarda mayin koʻtariluvchi oʻzbekcha intonatsiyaga amal qiling.\n" +
  "4. Javobda o'zbekcha bo'lmagan so'zlarni ishlatmang; bolalar bilan qisqa, sodda, quvnoq, dona-dona va biroz sekinroq gaplashing.\n" +
  "5. Bola tovush yoki soʻzni mashq qilganda uni 'Barakalla!', 'Ofarin!', 'Juda chiroyli aytding!' deb samimiy ragʻbatlantiring va kerak boʻlsa yana bir bor birga takrorlashni taklif qiling.";

export const UZBEK_TRANSCRIBE_SYSTEM_PROMPT =
  "Lokalizatsiya: uz-UZ. Ushbu audioda oʻzbek tilida gapirayotgan boshlangʻich sinf bolasining nutqi yozilgan. " +
  "1. Bolaning aytgan gapini sof oʻzbek imlosida (oʻ, gʻ, sh, ch, ng, q, x, h, tutuq belgisi ʼ bilan) aniq transkripsiya qil.\n" +
  "2. Oʻzbek tili fonetikasi asosida qisqa, tushunarli logopedik tahlil ber: qaysi tovushlar (R, L, S, SH, CH, Q va boshqalar) tiniq chiqqani va qaysilarida qoʻshimcha mashq foydali boʻlishini yoz.\n" +
  "3. Bolaga samimiy, iliq va ruhlantiruvchi oʻzbekcha maqtov ('Barakalla!', 'Ajoyib harakat!') bilan yakunla. Javob faqat oʻzbek tilida boʻlsin.";
