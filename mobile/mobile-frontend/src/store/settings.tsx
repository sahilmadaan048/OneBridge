import React, { createContext, useContext, useMemo, useState } from 'react';
import { FeatureFlags, FeatureKey } from '../types';
import { DEFAULT_PERSONA_ID } from '../data/personas';

/**
 * App-wide user settings configured on the Profile screen. Held in-memory for
 * the demo (resets on reload); a production build would persist these via
 * AsyncStorage / the backend user profile.
 */
interface SettingsValue {
  /** The user's own spoken language (default selected). */
  myLanguage: string;
  setMyLanguage: (code: string) => void;

  /** The user's own phone number — used as Speaker A when starting a bridge call. */
  myPhone: string;
  setMyPhone: (phone: string) => void;

  /** Whether the Contacts permission has been granted in-app. */
  contactsGranted: boolean;
  setContactsGranted: (granted: boolean) => void;

  /** Feature toggles. */
  features: FeatureFlags;
  toggleFeature: (key: FeatureKey) => void;

  /** Selected voice persona id. */
  personaId: string;
  setPersonaId: (id: string) => void;
}

const DEFAULT_FEATURES: FeatureFlags = {
  transcription: true,
  oneBridgeSuggestion: true,
  heyOneBridge: true,
  meetingTranscript: true,
};

const SettingsContext = createContext<SettingsValue | undefined>(undefined);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [myLanguage, setMyLanguage] = useState('EN');
  const [myPhone, setMyPhone] = useState('');
  const [contactsGranted, setContactsGranted] = useState(false);
  const [features, setFeatures] = useState<FeatureFlags>(DEFAULT_FEATURES);
  const [personaId, setPersonaId] = useState(DEFAULT_PERSONA_ID);

  const value = useMemo<SettingsValue>(
    () => ({
      myLanguage,
      setMyLanguage,
      myPhone,
      setMyPhone,
      contactsGranted,
      setContactsGranted,
      features,
      toggleFeature: (key) =>
        setFeatures((f) => ({ ...f, [key]: !f[key] })),
      personaId,
      setPersonaId,
    }),
    [myLanguage, myPhone, contactsGranted, features, personaId]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within a SettingsProvider');
  return ctx;
}
