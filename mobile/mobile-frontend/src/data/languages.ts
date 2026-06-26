import { Language } from '../types';

/**
 * Languages OneBridge can translate between. The first entry (English) is the
 * default "My language" on the Profile screen. Codes are short, human-readable
 * tokens shown on transcript chips; they map 1:1 to the backend language enum
 * once Abhijit's multi-language pipeline lands (LLD §6.2).
 */
export const LANGUAGES: Language[] = [
  { code: 'EN', label: 'English', native: 'English', flag: '🇬🇧' },
  { code: 'HI', label: 'Hindi', native: 'हिन्दी', flag: '🇮🇳' },
  { code: 'ES', label: 'Spanish', native: 'Español', flag: '🇪🇸' },
  { code: 'FR', label: 'French', native: 'Français', flag: '🇫🇷' },
  { code: 'DE', label: 'German', native: 'Deutsch', flag: '🇩🇪' },
  { code: 'PT', label: 'Portuguese', native: 'Português', flag: '🇵🇹' },
  { code: 'AR', label: 'Arabic', native: 'العربية', flag: '🇸🇦' },
  { code: 'ZH', label: 'Chinese', native: '中文', flag: '🇨🇳' },
  { code: 'JA', label: 'Japanese', native: '日本語', flag: '🇯🇵' },
  { code: 'TA', label: 'Tamil', native: 'தமிழ்', flag: '🇮🇳' },
  { code: 'TE', label: 'Telugu', native: 'తెలుగు', flag: '🇮🇳' },
  { code: 'BN', label: 'Bengali', native: 'বাংলা', flag: '🇧🇩' },
  { code: 'MR', label: 'Marathi', native: 'मराठी', flag: '🇮🇳' },
  { code: 'RU', label: 'Russian', native: 'Русский', flag: '🇷🇺' },
  { code: 'IT', label: 'Italian', native: 'Italiano', flag: '🇮🇹' },
];

const LANG_MAP: Record<string, Language> = LANGUAGES.reduce(
  (acc, l) => ({ ...acc, [l.code]: l }),
  {} as Record<string, Language>
);

export function getLanguage(code: string): Language {
  return LANG_MAP[code] ?? { code, label: code, native: code, flag: '🌐' };
}
