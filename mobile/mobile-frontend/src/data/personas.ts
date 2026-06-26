import { Persona } from '../types';

/**
 * Voice personas used to synthesize the translated audio that the other party
 * hears (ElevenLabs voice on the backend, LLD §6.4). The user picks one on the
 * Profile screen; "My personal persona" clones the user's own voice timbre.
 */
export const PERSONAS: Persona[] = [
  {
    id: 'persona-me',
    name: 'My personal persona',
    gender: 'custom',
    description: 'A clone of your own voice, so you always sound like you.',
    accent: 'Your voice',
    icon: 'happy-outline',
  },
  {
    id: 'persona-aarav',
    name: 'Aarav',
    gender: 'male',
    description: 'Warm, confident male voice with a neutral accent.',
    accent: 'Neutral · Male',
    icon: 'man-outline',
  },
  {
    id: 'persona-noah',
    name: 'Noah',
    gender: 'male',
    description: 'Calm, professional male voice for business calls.',
    accent: 'Professional · Male',
    icon: 'man-outline',
  },
  {
    id: 'persona-isha',
    name: 'Isha',
    gender: 'female',
    description: 'Friendly, clear female voice with a soft tone.',
    accent: 'Friendly · Female',
    icon: 'woman-outline',
  },
  {
    id: 'persona-maya',
    name: 'Maya',
    gender: 'female',
    description: 'Crisp, energetic female voice for fast conversations.',
    accent: 'Energetic · Female',
    icon: 'woman-outline',
  },
];

export const DEFAULT_PERSONA_ID = 'persona-me';

export function getPersona(id: string): Persona {
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS[0];
}
