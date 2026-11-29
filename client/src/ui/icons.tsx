// Minimal line icons for weapons and abilities (24px grid, currentColor).
import type { AbilityId, WeaponId } from '../../../shared/constants';

const S = (d: JSX.Element) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>;

export const WeaponIcon = ({ w }: { w: WeaponId }) => {
  switch (w) {
    case 'katana': return S(<><path d="M4 20l3-3" /><path d="M6 15l3 3" /><path d="M8 16L20 4" /></>);
    case 'dual': return S(<><path d="M4 20L14 10" /><path d="M20 20L10 10" /><path d="M14 10l2-6" /><path d="M10 10L8 4" /></>);
    case 'hammer': return S(<><path d="M5 19l9-9" /><rect x="12" y="3" width="9" height="6" rx="1" transform="rotate(45 16.5 6)" /></>);
    case 'staff': return S(<><path d="M5 19L16 8" /><circle cx="18" cy="6" r="3" /></>);
    case 'axe': return S(<><path d="M5 19L17 7" /><path d="M14 4c3 0 6 3 6 6l-4-1-1-4z" /></>);
    case 'greatsword': return S(<><path d="M4 20l2.5-2.5" /><path d="M4.5 15.5l4 4" /><path d="M7.5 16.5L20 4v4L9.5 18.5" /></>);
    case 'spear': return S(<><path d="M4 20L16 8" /><path d="M16 8l1-5 4-1-1 4-4 2z" /></>);
    case 'scythe': return S(<><path d="M6 21L14 5" /><path d="M14 5c3-2 6-1 7 1-3-1-5 0-7 3" /></>);
    case 'gauntlets': return S(<><rect x="5" y="9" width="14" height="10" rx="3" /><path d="M8 9V6M12 9V5M16 9V6" /></>);
    case 'rapier': return S(<><path d="M5 19L20 4" /><path d="M4 15a4 4 0 005 5" /></>);
    case 'mace': return S(<><path d="M5 19l7-7" /><circle cx="15" cy="9" r="4" /><path d="M15 3v2M21 9h-2M19.2 4.8l-1.4 1.4" /></>);
    case 'odachi': return S(<><path d="M3 21l3-3" /><path d="M5 16l3 3" /><path d="M7 17C12 12 17 6 21 3c-2 5-7 10-12 15" /></>);
    case 'fans': return S(<><path d="M12 20L4 9a10 10 0 0116 0z" /><path d="M12 20V9M12 20L8 10M12 20l4-10" /></>);
    case 'kusarigama': return S(<><path d="M7 4c4-1 7 2 6 6" /><path d="M13 10l-5 5" /><circle cx="15" cy="17" r="1" /><circle cx="18" cy="19" r="1" /><circle cx="21" cy="21" r="1" /></>);
    case 'tonfa': return S(<><path d="M5 19L17 7" /><path d="M10 10l-3-3" /><path d="M14 18L20 12" /></>);
    case 'raylaser': return S(<><path d="M4 16l5-5" /><rect x="8" y="6" width="9" height="5" rx="2" transform="rotate(-45 12.5 8.5)" /><path d="M17 3l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" /></>);
    case 'plasma': return S(<><path d="M5 19l3-3" /><path d="M8 16L19 5" strokeWidth={3} /><path d="M6 14l4 4" /></>);
    case 'raillance': return S(<><path d="M4 20L18 6" /><path d="M15 4l5 5" /><path d="M18 6l3-3" /><path d="M9 13l2 2M12 10l2 2" /></>);
    default: return S(<><path d="M7 11V7a2 2 0 014 0v4" /><path d="M11 10V6a2 2 0 014 0v5" /><path d="M15 10a2 2 0 014 0v4a6 6 0 01-6 6h-1a6 6 0 01-5-3l-2-4a2 2 0 013-2l1 1" /></>);
  }
};

export const AbilityIcon = ({ a }: { a: AbilityId }) => {
  switch (a) {
    case 'shockwave': return S(<><circle cx="12" cy="12" r="2" /><path d="M7 7a7 7 0 000 10" /><path d="M17 7a7 7 0 010 10" /><path d="M4 4a11 11 0 000 16" /><path d="M20 4a11 11 0 010 16" /></>);
    case 'blink': return S(<><path d="M4 12h9" /><path d="M10 8l4 4-4 4" /><path d="M18 5v14" /></>);
    case 'slam': return S(<><path d="M12 3v10" /><path d="M8 9l4 4 4-4" /><path d="M3 19h18" /><path d="M6 16l-2 3" /><path d="M18 16l2 3" /></>);
    case 'grapple': return S(<><path d="M4 20l10-10" /><path d="M14 4v6h6" /><path d="M14 10l6-6" /></>);
    case 'tornado': return S(<><path d="M4 5h16" /><path d="M6 9h12" /><path d="M8 13h8" /><path d="M10 17h4" /><path d="M12 21v-4" /></>);
    case 'uppercut': return S(<><path d="M12 21V7" /><path d="M7 12l5-5 5 5" /><path d="M5 3h14" /></>);
  }
};

export const GearIcon = () => S(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></>);
export const SkullIcon = () => S(<><path d="M12 3a8 8 0 00-5 14v3h10v-3a8 8 0 00-5-14z" /><circle cx="9" cy="11" r="1.5" /><circle cx="15" cy="11" r="1.5" /><path d="M10 20v-2M14 20v-2" /></>);
