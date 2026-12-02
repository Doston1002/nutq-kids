/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';
import {
  normalizeUzbekSpeechText,
  buildUzbekTtsStyle,
  resolveUzbekIntonation,
  UZBEK_LOCALE,
  UZBEK_TTS_VOICE_NAME,
  UZBEK_LIVE_VOICE_NAME,
  UZBEK_LIVE_SYSTEM_INSTRUCTION,
  UZBEK_TRANSCRIBE_SYSTEM_PROMPT,
} from './uzbek-speech.util.ts';

interface MasteryCongratsCacheEntry {
  messageText: string;
  audioBase64: string;
  mimeType: string;
  targetSound: string;
  modelUsed: string;
}

const TTS_CACHE_MAX_ITEMS = 300;
const MASTERY_CONGRATS_CACHE_MAX = 80;
const MASTERY_MANDATORY_SLOGAN = 'Tabriklaymiz, sen haqiqiy notiqsan!';

const MASTERY_SOUND_TRAITS: Record<string, { label: string; trait: string }> = {
  R: {
    label: 'R',
    trait: 'jarangli, dadil va aniq «R» tovushi (raketa, arava, barakalla kabi soʻzlarda)',
  },
  L: {
    label: 'L',
    trait: 'mayin, ravon va ohangdor «L» tovushi (lola, olma, bulut kabi soʻzlarda)',
  },
  S: {
    label: 'S',
    trait: 'tiniq, yorqin va sof «S» tovushi (savat, soat, osmon kabi soʻzlarda)',
  },
  SH: {
    label: 'SH',
    trait: 'yumshoq, chiroyli va tiniq «SH» tovushi (shar, quyosh, shamol kabi soʻzlarda)',
  },
  CH: {
    label: 'CH',
    trait: 'chaqqon, aniq va shoʻx «CH» tovushi (choynak, qushcha, olcha kabi soʻzlarda)',
  },
  Q: {
    label: 'Q',
    trait: 'chuqur, salobatli va jarangdor «Q» tovushi (quyosh, qalam, qaldirgʻoch kabi soʻzlarda)',
  },
};

function ensureMandatorySlogan(rawText: string): string {
  const cleaned = rawText
    .replace(/[*_#`~"]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return MASTERY_MANDATORY_SLOGAN;
  }

  const normalizedCheck = cleaned.toLowerCase().replace(/['’‘ʻʼ]/g, '');
  if (normalizedCheck.includes('tabriklaymiz, sen haqiqiy notiqsan')) {
    return cleaned;
  }

  return `${MASTERY_MANDATORY_SLOGAN} ${cleaned}`;
}

@Injectable()
export class GeminiService {
  private aiClient: GoogleGenAI | null = null;
  private cachedApiKey = '';
  private readonly uzbekTtsCache = new Map<string, string>();
  private readonly masteryCongratsCache = new Map<string, MasteryCongratsCacheEntry>();

  private getClient(): GoogleGenAI {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!this.aiClient || this.cachedApiKey !== apiKey) {
      this.cachedApiKey = apiKey;
      this.aiClient = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
    return this.aiClient;
  }

  private getCachedTts(key: string): string | undefined {
    const existing = this.uzbekTtsCache.get(key);
    if (existing) {
      this.uzbekTtsCache.delete(key);
      this.uzbekTtsCache.set(key, existing);
    }
    return existing;
  }

  private setCachedTts(key: string, base64Wav: string): void {
    if (this.uzbekTtsCache.size >= TTS_CACHE_MAX_ITEMS) {
      const oldestKey = this.uzbekTtsCache.keys().next().value;
      if (oldestKey) this.uzbekTtsCache.delete(oldestKey);
    }
    this.uzbekTtsCache.set(key, base64Wav);
  }

  private getCachedMasteryCongrats(key: string): MasteryCongratsCacheEntry | undefined {
    const existing = this.masteryCongratsCache.get(key);
    if (existing) {
      this.masteryCongratsCache.delete(key);
      this.masteryCongratsCache.set(key, existing);
    }
    return existing;
  }

  private setCachedMasteryCongrats(key: string, value: MasteryCongratsCacheEntry): void {
    if (this.masteryCongratsCache.size >= MASTERY_CONGRATS_CACHE_MAX) {
      const oldestKey = this.masteryCongratsCache.keys().next().value;
      if (oldestKey) this.masteryCongratsCache.delete(oldestKey);
    }
    this.masteryCongratsCache.set(key, value);
  }

  getHealth() {
    return {
      status: 'ok',
      app: 'Notiq-Kids',
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      uzbekVoiceModel: 'gemini-3.8-flash-lite-tts',
      locale: UZBEK_LOCALE,
    };
  }

  async synthesizeUzbekTts(body: Record<string, any>) {
    const {
      text,
      rate = 0.85,
      locale = UZBEK_LOCALE,
      intonation = 'instruction',
      targetSound,
    } = body || {};

    if (!text || typeof text !== 'string') {
      throw new BadRequestException('Matn kiritilmadi');
    }

    const normalizedText = normalizeUzbekSpeechText(text).slice(0, 1400);
    if (!normalizedText) {
      throw new BadRequestException('O‘qiladigan o‘zbekcha matn bo‘sh');
    }

    const resolvedLocale = locale === 'uz-UZ' ? UZBEK_LOCALE : UZBEK_LOCALE;
    const resolvedIntonation = resolveUzbekIntonation(intonation);
    const resolvedTargetSound =
      typeof targetSound === 'string' ? targetSound.trim().slice(0, 6) : '';
    const numericRate =
      typeof rate === 'number' && !Number.isNaN(rate)
        ? Math.max(0.65, Math.min(1.25, rate))
        : 0.85;
    const rateBucket = Math.round(numericRate * 10) / 10;
    const cacheKey = `${UZBEK_TTS_VOICE_NAME}|${resolvedLocale}|${resolvedIntonation}|${resolvedTargetSound}|${rateBucket}|${normalizedText}`;

    const cachedWav = this.getCachedTts(cacheKey);
    if (cachedWav) {
      return {
        audioBase64: cachedWav,
        mimeType: 'audio/wav',
        cached: true,
        locale: resolvedLocale,
        intonation: resolvedIntonation,
        voiceName: UZBEK_TTS_VOICE_NAME,
        modelUsed: 'gemini-3.8-flash-lite-tts',
      };
    }

    const ai = this.getClient();
    let base64Audio: string | undefined;
    let ttsModelUsed = 'gemini-3.8-flash-lite-tts';
    let lastErrMessage = '';

    for (const candidateTtsModel of ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const) {
      try {
        const response = await ai.models.generateContent({
          model: candidateTtsModel,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: normalizedText,
                  speechMetadata: {
                    style: buildUzbekTtsStyle(
                      numericRate,
                      resolvedIntonation,
                      resolvedLocale,
                      resolvedTargetSound || undefined
                    ),
                  },
                } as any,
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              languageCode: 'uz',
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: UZBEK_TTS_VOICE_NAME },
              },
            },
          },
        });

        const candidateAudio =
          response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (candidateAudio) {
          base64Audio = candidateAudio;
          ttsModelUsed = candidateTtsModel;
          break;
        }
      } catch (ttsErr: any) {
        console.warn(
          `${candidateTtsModel} unavailable for /api/gemini/tts:`,
          ttsErr?.status || ttsErr?.message || ttsErr
        );
        lastErrMessage = String(ttsErr?.message || '');
      }
    }

    if (!base64Audio) {
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(lastErrMessage);
      throw new HttpException(
        {
          error: isQuota
            ? 'Gemini ovoz limiti vaqtincha to‘ldi. Birozdan so‘ng qayta urinib ko‘ring.'
            : 'Gemini TTS o‘zbekcha audio qaytarmadi. Iltimos, qayta urinib ko‘ring.',
        },
        isQuota ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.BAD_GATEWAY
      );
    }

    this.setCachedTts(cacheKey, base64Audio);

    return {
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
      cached: false,
      locale: resolvedLocale,
      intonation: resolvedIntonation,
      voiceName: UZBEK_TTS_VOICE_NAME,
      modelUsed: ttsModelUsed,
    };
  }

  async generateMasteryCongrats(body: Record<string, any>) {
    const {
      targetSound = 'R',
      studentName = '',
      soundTitle = '',
      isAllSixMastered = false,
    } = body || {};

    const rawSound =
      typeof targetSound === 'string' ? targetSound.trim().toUpperCase().slice(0, 6) : 'R';
    const normalizedSound = rawSound || 'R';
    const soundProfile = MASTERY_SOUND_TRAITS[normalizedSound] || {
      label: normalizedSound,
      trait: `«${normalizedSound}» tovushi`,
    };
    const rawName = typeof studentName === 'string' ? studentName.trim().slice(0, 50) : '';
    const hasPersonalName = Boolean(
      rawName &&
        rawName.toLowerCase() !== 'o‘quvchi' &&
        rawName.toLowerCase() !== "o'quvchi"
    );
    const cleanName = hasPersonalName ? rawName : '';
    const cleanSoundTitle = typeof soundTitle === 'string' ? soundTitle.trim().slice(0, 60) : '';
    const allSix = Boolean(isAllSixMastered);

    const cacheKey = `${normalizedSound}|${cleanName.toLowerCase()}|${allSix ? 'all6' : 'single'}`;
    const cachedEntry = this.getCachedMasteryCongrats(cacheKey);
    if (cachedEntry) {
      return {
        ...cachedEntry,
        cached: true,
        locale: UZBEK_LOCALE,
        voiceName: UZBEK_TTS_VOICE_NAME,
      };
    }

    const prompt =
      "Sen 'Notiq-Kids' bolalar nutqini rivojlantirish platformasining mehribon, quvnoq oʻzbek logoped ustozisan.\n" +
      `Bola ${cleanName ? `(${cleanName})` : ''} hozirgina «${soundProfile.label}» tovushi (${cleanSoundTitle || soundProfile.trait}) boʻyicha barcha 8 bosqichni (8/8) muvaffaqiyatli yakunlab, 'Notiq Ustasi' unvoni va raqamli nishonini qoʻlga kiritdi` +
      (allSix ? ' hamda barcha 6 ta tovushni toʻliq zabt etib Oliy Notiq Ustasi boʻldi' : '') +
      '.\n\n' +
      "Vazifa: Bolaga ovozli oʻqib beriladigan 2–3 qisqa jumladan iborat samimiy, ruhlantiruvchi oʻzbekcha tabrik yoz.\n" +
      "QAT'IY QOIDALAR:\n" +
      `1. Matn ichida aynan mana shu jumla soʻzma-soʻz boʻlishi SHART: "${MASTERY_MANDATORY_SLOGAN}"\n` +
      `2. Aynan «${soundProfile.label}» tovushining goʻzal xususiyatini (${soundProfile.trait}) qisqacha maqtab oʻt.\n` +
      (cleanName ? `3. Bolaning ismini (${cleanName}) iliq tilga ol.\n` : '') +
      "4. Faqat sof oʻzbek adabiy tilida (oʻ, gʻ, sh, ch, ng, ʼ) yoz. Emoji, qoʻshtirnoq, yulduzcha, raqamli roʻyxat yoki izoh qoʻshma — faqat tayyor ogʻzaki tabrik matnini qaytar.\n" +
      "5. Umumiy uzunligi 25–42 soʻz atrofida boʻlsin, bola eshitib quvonsin.";

    const ai = this.getClient();
    let generatedText = '';
    let textModelUsed = 'gemini-4-hydrogen';

    try {
      const textResponse = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      generatedText = (textResponse.text || '').trim();
    } catch (primaryErr) {
      console.warn(
        'gemini-4-hydrogen busy during mastery congrats, falling back to gemini-3.1-flash-lite:',
        primaryErr
      );
      textModelUsed = 'gemini-3.1-flash-lite';
      const fallbackResponse = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
      });
      generatedText = (fallbackResponse.text || '').trim();
    }

    if (!generatedText) {
      throw new HttpException(
        { error: 'Gemini AI tabrik matnini qaytarmadi. Iltimos, qayta urinib ko‘ring.' },
        HttpStatus.BAD_GATEWAY
      );
    }

    const messageText = ensureMandatorySlogan(generatedText).slice(0, 420);
    const normalizedSpeechText = normalizeUzbekSpeechText(messageText);

    let base64Audio: string | undefined;
    let ttsModelUsed = 'gemini-3.8-flash-lite-tts';
    let ttsErrorMessage = '';

    for (const candidateTtsModel of ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const) {
      try {
        const ttsResponse = await ai.models.generateContent({
          model: candidateTtsModel,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: normalizedSpeechText,
                  speechMetadata: {
                    style: buildUzbekTtsStyle(0.9, 'celebration', UZBEK_LOCALE, normalizedSound),
                  },
                } as any,
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              languageCode: 'uz',
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: UZBEK_TTS_VOICE_NAME },
              },
            },
          },
        });

        const candidateAudio =
          ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (candidateAudio) {
          base64Audio = candidateAudio;
          ttsModelUsed = candidateTtsModel;
          break;
        }
      } catch (ttsErr: any) {
        console.warn(
          `${candidateTtsModel} unavailable for mastery congrats:`,
          ttsErr?.status || ttsErr?.message || ttsErr
        );
        ttsErrorMessage = String(ttsErr?.message || '');
      }
    }

    if (!base64Audio) {
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(ttsErrorMessage);
      return {
        messageText,
        audioBase64: null,
        mimeType: null,
        targetSound: normalizedSound,
        cached: false,
        locale: UZBEK_LOCALE,
        voiceName: UZBEK_TTS_VOICE_NAME,
        modelUsed: textModelUsed,
        ttsFallbackRequired: true,
        ttsWarning: isQuota
          ? 'Gemini ovoz limiti vaqtincha band — tabrik qurilma ovozida o‘qiladi.'
          : 'Gemini ovoz xizmati vaqtincha band — tabrik qurilma ovozida o‘qiladi.',
      };
    }

    const entry: MasteryCongratsCacheEntry = {
      messageText,
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
      targetSound: normalizedSound,
      modelUsed: `${textModelUsed} + ${ttsModelUsed}`,
    };

    this.setCachedMasteryCongrats(cacheKey, entry);

    return {
      ...entry,
      cached: false,
      locale: UZBEK_LOCALE,
      voiceName: UZBEK_TTS_VOICE_NAME,
    };
  }

  async transcribeAudio(body: Record<string, any>) {
    const { audioBase64, mimeType = 'audio/webm', prompt } = body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      throw new BadRequestException('audioBase64 talab qilinadi');
    }

    const ai = this.getClient();
    const audioPart = {
      inlineData: {
        mimeType: typeof mimeType === 'string' && mimeType ? mimeType : 'audio/webm',
        data: audioBase64,
      },
    };

    const transcriptionPrompt =
      typeof prompt === 'string' && prompt.trim()
        ? `${UZBEK_TRANSCRIBE_SYSTEM_PROMPT}\nQo‘shimcha topshiriq: ${prompt.trim().slice(0, 600)}`
        : UZBEK_TRANSCRIBE_SYSTEM_PROMPT;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: { parts: [audioPart, { text: transcriptionPrompt }] },
    });

    return {
      transcript: response.text || '',
      modelUsed: 'gemini-3.5-transcribe',
    };
  }

  async evaluatePronunciation(body: Record<string, any>) {
    const {
      audioBase64,
      mimeType = 'audio/webm',
      targetPhrase,
      targetSound,
      levelTitle,
      acousticSummary,
      includeAudioFeedback,
    } = body || {};

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      throw new BadRequestException('Ovoz yozuvi topilmadi');
    }
    if (!targetPhrase || typeof targetPhrase !== 'string') {
      throw new BadRequestException('Maqsadli so‘z yoki ibora ko‘rsatilmadi');
    }

    const cleanTarget = targetPhrase.trim().slice(0, 240);
    const cleanSound = typeof targetSound === 'string' ? targetSound.trim().slice(0, 12) : '';
    const cleanLevel = typeof levelTitle === 'string' ? levelTitle.trim().slice(0, 80) : '';

    const ai = this.getClient();
    const transcribePrompt =
      "Lokalizatsiya: uz-UZ. Ushbu audioda boshlang‘ich sinf bolasi o‘zbek tilida talaffuz mashqi bajarmoqda. " +
      `Maqsadli so‘z yoki ibora: "${cleanTarget}". ` +
      (cleanSound ? `Mashq qilinayotgan tovush: "${cleanSound}". ` : '') +
      "Faqat bolaning haqiqatda aytgan o‘zbekcha so‘zini yoki tovushini aniq yozib ber (ortiqcha izohsiz). " +
      "Agar hech qanday tushunarli nutq yoki tovush eshitilmasa, faqat 'ESHITILMADI' deb yoz.";

    const transcribeResponse = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: typeof mimeType === 'string' && mimeType ? mimeType : 'audio/webm',
              data: audioBase64,
            },
          },
          { text: transcribePrompt },
        ],
      },
    });

    const rawTranscript = (transcribeResponse.text || '').trim();
    const noSpeechHeard = !rawTranscript || rawTranscript.toUpperCase() === 'ESHITILMADI';

    const acousticContext = acousticSummary
      ? `Akustik o‘lchovlar: o‘rtacha tiniqlik ${Math.round(Number(acousticSummary.averageClarity) || 0)}%, ` +
        `eng yuqori ovoz kuchi ${Math.round(Number(acousticSummary.peakVolume) || 0)}%, ` +
        `faol nutq ulushi ${Math.round(Number(acousticSummary.activeSpeechRatio) || 0)}%.`
      : '';

    const evaluationPrompt =
      "Sen 'Notiq-Kids' platformasining ona tili oʻzbek boʻlgan mehribon, kamsitmaydigan bolalar logoped ustozisan.\n" +
      `Maqsadli soʻz/ibora: "${cleanTarget}"\n` +
      (cleanSound ? `Maqsadli tovush: "${cleanSound}"\n` : '') +
      (cleanLevel ? `Mashq darajasi: "${cleanLevel}"\n` : '') +
      `Boladan eshitilgan transkripsiya: "${noSpeechHeard ? '(aniq nutq eshitilmadi)' : rawTranscript}"\n` +
      `${acousticContext}\n\n` +
      "Vazifa: Bolaning nutqini ikki asosiy mezon boʻyicha — 1) TINIQLIK (ovoz balandligi, ravonligi, dona-dona eshitilishi) va 2) TOʻGʻRI TALAFFUZ (maqsadli tovush va soʻzning toʻgʻri aytilishi) boʻyicha bahola hamda bolaga aytib beriladigan qisqa oʻzbekcha audio-aloqa matnini yoz.\n" +
      "- Agar nutq eshitilmagan boʻlsa: clarityScore va pronunciationScore 15 dan oshmasin, isSuccess=false boʻlsin, muloyimlik bilan mikrofonga yaqinroq va balandroq aytishni soʻra.\n" +
      "- Agar bola maqsadli soʻz/tovushga yaqin yoki toʻgʻri aytgan boʻlsa: pronunciationScore 70..100, isSuccess=true boʻlsin.\n" +
      "- Agar qisman mos boʻlsa: pronunciationScore 40..69, isSuccess=false boʻlsin va aniq, sodda artikulyatsion maslahat ber.\n" +
      "- spokenFeedbackText 2–3 qisqa jumladan iborat, tabiiy jonli ogʻzaki oʻzbek tilida (hech qanday raqamli belgi yoki emojisiz) boʻlsin: avval iliq maqtov, soʻng tiniqlik va toʻgʻri talaffuz boʻyicha qisqa fikr hamda maslahat.\n" +
      "- Barcha matnlar sof oʻzbek adabiy tilida (oʻ, gʻ, sh, ch, ng, tutuq belgisi) boʻlsin.";

    const evaluationSchema = {
      type: Type.OBJECT,
      properties: {
        transcript: {
          type: Type.STRING,
          description: "Bolaning aytgan o‘zbekcha matni (yoki eshitilmagan bo‘lsa qisqa izoh).",
        },
        clarityScore: {
          type: Type.INTEGER,
          description: "0 dan 100 gacha nutq tiniqligi (ovoz aniqligi va ravonligi) foizi.",
        },
        clarityFeedback: {
          type: Type.STRING,
          description: "Tiniqlik bo‘yicha 1 jumlali sodda o‘zbekcha baho.",
        },
        pronunciationScore: {
          type: Type.INTEGER,
          description: "0 dan 100 gacha to‘g‘ri talaffuz (maqsadli so‘z va tovushga moslik) foizi.",
        },
        pronunciationFeedback: {
          type: Type.STRING,
          description: "To‘g‘ri talaffuz va maqsadli tovush bo‘yicha 1 jumlali aniq o‘zbekcha baho.",
        },
        isSuccess: {
          type: Type.BOOLEAN,
          description: "Urinish muvaffaqiyatli bo‘ldimi (odatda pronunciationScore >= 65).",
        },
        praise: {
          type: Type.STRING,
          description: "Bolani ruhlantiruvchi 1 jumlali iliq o‘zbekcha maqtov.",
        },
        tip: {
          type: Type.STRING,
          description: "Keyingi urinish uchun 1-2 jumlali aniq va sodda logopedik maslahat.",
        },
        targetSoundNote: {
          type: Type.STRING,
          description: "Maqsadli tovush (masalan R, L, Sh) talaffuzi bo‘yicha juda qisqa xulosa.",
        },
        spokenFeedbackText: {
          type: Type.STRING,
          description: "Bolaga o‘zbek tilida ovozli o‘qib beriladigan 2-3 jumlali iliq audio-aloqa (tiniqlik va to‘g‘ri talaffuz haqida).",
        },
      },
      required: [
        'transcript',
        'clarityScore',
        'clarityFeedback',
        'pronunciationScore',
        'pronunciationFeedback',
        'isSuccess',
        'praise',
        'tip',
        'targetSoundNote',
        'spokenFeedbackText',
      ],
    };

    let evalText = '';
    let evalModelUsed = 'gemini-4-hydrogen';

    try {
      const evalResponse = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: evaluationPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: evaluationSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      evalText = (evalResponse.text || '').trim();
    } catch (primaryErr) {
      console.warn(
        'gemini-4-hydrogen busy during pronunciation eval, falling back to gemini-3.1-flash-lite:',
        primaryErr
      );
      evalModelUsed = 'gemini-3.1-flash-lite';
      const fallbackResponse = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: evaluationPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: evaluationSchema,
        },
      });
      evalText = (fallbackResponse.text || '').trim();
    }

    if (!evalText) {
      throw new HttpException(
        { error: 'Gemini AI talaffuz tahlilini qaytarmadi. Iltimos, qayta urinib ko‘ring.' },
        HttpStatus.BAD_GATEWAY
      );
    }

    const parsed = JSON.parse(evalText);
    const clarityScore = Math.max(0, Math.min(100, Math.round(Number(parsed.clarityScore) || 0)));
    const pronunciationScore = Math.max(
      0,
      Math.min(100, Math.round(Number(parsed.pronunciationScore) || 0))
    );
    const isSuccess = Boolean(parsed.isSuccess);
    const praise = String(parsed.praise || 'Yaxshi harakat!');
    const tip = String(
      parsed.tip || 'Tovushni shoshilmasdan, dona-dona talaffuz qilib ko‘ring.'
    );
    const clarityFeedback = String(
      parsed.clarityFeedback ||
        (clarityScore >= 70
          ? 'Ovozingiz tiniq va aniq eshitildi.'
          : 'Ovozingizni biroz balandroq va dona-dona chiqarishga harakat qiling.')
    );
    const pronunciationFeedback = String(
      parsed.pronunciationFeedback ||
        (isSuccess
          ? `«${cleanTarget}» so‘zini to‘g‘ri talaffuz qildingiz.`
          : `«${cleanTarget}» so‘zidagi tovushlarni yana bir bor sekin takrorlab ko‘ring.`)
    );
    const spokenFeedbackText = normalizeUzbekSpeechText(
      String(
        parsed.spokenFeedbackText || `${praise} ${clarityFeedback} ${pronunciationFeedback} ${tip}`
      )
    ).slice(0, 600);

    let feedbackAudioBase64: string | undefined;
    let feedbackAudioMimeType: string | undefined;

    if (includeAudioFeedback !== false && spokenFeedbackText) {
      try {
        const ttsIntonation = isSuccess ? 'celebration' : 'instruction';
        const ttsResponse = await ai.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: spokenFeedbackText,
                  speechMetadata: {
                    style: buildUzbekTtsStyle(
                      0.88,
                      ttsIntonation,
                      UZBEK_LOCALE,
                      cleanSound || undefined
                    ),
                  },
                } as any,
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              languageCode: 'uz',
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: UZBEK_TTS_VOICE_NAME },
              },
            },
          },
        });

        const base64Audio = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (base64Audio) {
          feedbackAudioBase64 = base64Audio;
          feedbackAudioMimeType = 'audio/wav';
        }
      } catch (ttsErr) {
        console.warn('Inline Uzbek TTS audio-feedback generation skipped:', ttsErr);
      }
    }

    return {
      transcript: noSpeechHeard ? '' : parsed.transcript || rawTranscript,
      matchScore: pronunciationScore,
      clarityScore,
      clarityFeedback,
      pronunciationScore,
      pronunciationFeedback,
      isSuccess,
      praise,
      tip,
      targetSoundNote: String(parsed.targetSoundNote || ''),
      spokenFeedbackText,
      feedbackAudioBase64,
      feedbackAudioMimeType,
      locale: UZBEK_LOCALE,
      modelUsed: `gemini-3.5-transcribe + ${evalModelUsed} + gemini-3.8-flash-lite-tts`,
    };
  }

  async chat(body: Record<string, any>) {
    const {
      messages = [],
      message,
      model = 'gemini-4-hydrogen',
      systemInstruction,
    } = body || {};

    if (!message && (!Array.isArray(messages) || messages.length === 0)) {
      throw new BadRequestException('Xabar kiritilmadi');
    }

    const modelAliasMap: Record<string, string> = {
      'gemini-4-hydrogen': 'gemini-4-hydrogen',
      'gemini-3.1-flash-lite': 'gemini-3.1-flash-lite',
      'gemini-3.8-flash': 'gemini-4-hydrogen',
      'gemini-4-argon': 'gemini-4-hydrogen',
    };
    const chosenModel =
      typeof model === 'string' && modelAliasMap[model]
        ? modelAliasMap[model]
        : 'gemini-4-hydrogen';

    const defaultSysInstruction =
      "Siz 'Notiq-Kids' ta'lim platformasining ona tili oʻzbek boʻlgan doʻstona, mehribon va bilimdon sun'iy intellekt logoped ustozisiz ('Aqlli Notiq Ustoz'). " +
      "Shiorimiz: 'Eshit. Takrorla. Gapir. Rivojlan!' va 'Har bir bolaning ovozi — muhim!'. " +
      "Asosiy vazifalaringiz:\n" +
      "1. Faqat sof, adabiy oʻzbek tilida (oʻ, gʻ, sh, ch, ng, q, x, h imlo qoidalariga rioya qilib) javob bering.\n" +
      "2. Bolalarga toʻgʻri talaffuz, qiziqarli soʻz oʻyinlari, tez aytishlar va logopedik mashqlar oʻrgating.\n" +
      "3. Ota-onalar va logopedlarga bolaning nutqini rivojlantirish boʻyicha ilmiy va amaliy maslahatlar bering.\n" +
      "4. Agar foydalanuvchi ma'lum bir tovush (masalan: R, L, Sh, S, Ch, Q) haqida soʻrasa, unga artikulyatsion mashqlarni bosqichma-bosqich sodda tushuntiring.";

    const contents: any[] = [];
    if (Array.isArray(messages)) {
      for (const msg of messages) {
        if (msg && typeof msg.content === 'string') {
          contents.push({
            role: msg.role === 'model' ? 'model' : 'user',
            parts: [{ text: msg.content }],
          });
        }
      }
    }

    if (typeof message === 'string' && message.trim()) {
      contents.push({
        role: 'user',
        parts: [{ text: message }],
      });
    }

    const ai = this.getClient();
    const response = await ai.models.generateContent({
      model: chosenModel,
      contents,
      config: {
        systemInstruction:
          typeof systemInstruction === 'string' && systemInstruction.trim()
            ? systemInstruction
            : defaultSysInstruction,
      },
    });

    return {
      reply: response.text || '',
      modelUsed: chosenModel,
    };
  }

  async createLiveSession(callbacks: {
    onmessage: (message: any) => void;
    onerror: (err: any) => void;
    onclose: () => void;
  }) {
    const ai = this.getClient();
    return ai.live.connect({
      model: 'gemini-3.8-live',
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        speechConfig: {
          languageCode: 'uz',
          voiceConfig: { prebuiltVoiceConfig: { voiceName: UZBEK_LIVE_VOICE_NAME } },
        },
        systemInstruction: UZBEK_LIVE_SYSTEM_INSTRUCTION,
      },
      callbacks,
    });
  }
}
