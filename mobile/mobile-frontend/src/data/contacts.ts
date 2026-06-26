import { Contact } from '../types';

/**
 * Simulated phone contacts. In production this is read from the device address
 * book after the user grants the Contacts permission (expo-contacts). For the
 * offline demo we ship a realistic, multi-region list so the bridge-call flow
 * is fully clickable in Expo Go.
 */
export const CONTACTS: Contact[] = [
  { id: 'c1', name: 'Priya Sharma', phone: '+91 98765 43210', hasApp: true },
  { id: 'c2', name: 'David Chen', phone: '+1 415 555 0132', hasApp: false },
  { id: 'c3', name: 'Ravi Kumar', phone: '+91 90123 45678', hasApp: true },
  { id: 'c4', name: 'Sofia Rossi', phone: '+39 06 555 0144', hasApp: false },
  { id: 'c5', name: 'Mark Olsen', phone: '+1 312 555 0198', hasApp: false },
  { id: 'c6', name: 'Anita Desai', phone: '+91 98200 11223', hasApp: true },
  { id: 'c7', name: 'Liang Wei', phone: '+86 138 0013 8000', hasApp: false },
  { id: 'c8', name: 'Fatima Al-Sayed', phone: '+971 50 123 4567', hasApp: false },
  { id: 'c9', name: 'Hans Müller', phone: '+49 151 2345 678', hasApp: false },
  { id: 'c10', name: 'Yuki Tanaka', phone: '+81 90 1234 5678', hasApp: false },
  { id: 'c11', name: 'Lucas Almeida', phone: '+55 11 91234 5678', hasApp: false },
  { id: 'c12', name: 'Meera Nair', phone: '+91 99887 76655', hasApp: true },
  { id: 'c13', name: 'Carlos García', phone: '+34 612 345 678', hasApp: false },
  { id: 'c14', name: 'Olivia Brown', phone: '+44 7700 900123', hasApp: false },
];
