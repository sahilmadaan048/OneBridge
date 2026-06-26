import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";
import * as Contacts from "expo-contacts";
import { Contact } from "../types";
import { CONTACTS as DEMO_CONTACTS } from "./contacts";

export type ContactsStatus = "loading" | "granted" | "denied" | "unsupported";

export interface DeviceContactsState {
  contacts: Contact[];
  status: ContactsStatus;
  /** True when we fell back to the bundled demo list. */
  usingDemo: boolean;
  reload: () => Promise<void>;
}

/** Collapse a raw device phone string to a clean, comparable form. */
function cleanPhone(raw?: string): string {
  if (!raw) return "";
  return raw.replace(/[^\d+]/g, "");
}

/** Map an expo-contacts record into our app Contact shape. */
function toContact(c: Contacts.Contact): Contact | null {
  const name = (c.name || "").trim();
  const number = c.phoneNumbers?.find((p) => p.number)?.number;
  const phone = (number || "").trim();
  if (!name || !phone) return null;
  return {
    id: (c as { id?: string }).id ?? `${name}-${cleanPhone(phone)}`,
    name,
    phone,
    hasApp: false,
  };
}

/** Remove duplicates by normalized phone number, keeping the first seen. */
function dedupe(list: Contact[]): Contact[] {
  const seen = new Set<string>();
  const out: Contact[] = [];
  for (const c of list) {
    const key = cleanPhone(c.phone);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/**
 * Loads the real device address book after requesting the Contacts permission.
 * Falls back to the bundled demo list on web, when permission is denied, or
 * when the device has no usable contacts — so the call flow is always testable.
 */
export function useDeviceContacts(): DeviceContactsState {
  const [contacts, setContacts] = useState<Contact[]>(DEMO_CONTACTS);
  const [status, setStatus] = useState<ContactsStatus>("loading");
  const [usingDemo, setUsingDemo] = useState(true);

  const load = useCallback(async () => {
    if (Platform.OS === "web") {
      setContacts(DEMO_CONTACTS);
      setUsingDemo(true);
      setStatus("unsupported");
      return;
    }

    setStatus("loading");
    try {
      const { status: perm } = await Contacts.requestPermissionsAsync();
      if (perm !== "granted") {
        setContacts(DEMO_CONTACTS);
        setUsingDemo(true);
        setStatus("denied");
        return;
      }

      const { data } = await Contacts.getContactsAsync({
        fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers],
      });

      const mapped = dedupe(
        (data || []).map(toContact).filter((c): c is Contact => c !== null),
      );

      if (mapped.length === 0) {
        setContacts(DEMO_CONTACTS);
        setUsingDemo(true);
      } else {
        setContacts(mapped);
        setUsingDemo(false);
      }
      setStatus("granted");
    } catch {
      setContacts(DEMO_CONTACTS);
      setUsingDemo(true);
      setStatus("denied");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { contacts, status, usingDemo, reload: load };
}
