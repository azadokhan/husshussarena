// Skins (full-body effect finishes) and emotes. Cosmetic only, earned coins or creator grant.

export type SkinId = 'none' | 'marble' | 'neon' | 'frost' | 'toxic' | 'holo' | 'void' | 'prism' | 'creator';
export type CosRarity = 'Common' | 'Rare' | 'Epic' | 'Legendary' | 'Mythic' | 'Creator';

export const COS_RARITY_COLOR: Record<CosRarity, string> = {
  Common: '#D9DED8', Rare: '#7FD1C1', Epic: '#A8E66A', Legendary: '#F2C14E', Mythic: '#C59BEB', Creator: '#202720',
};

export interface SkinDef { id: SkinId; name: string; rarity: CosRarity; price: number; desc: string; creator?: boolean }
export const SKINS: Record<SkinId, SkinDef> = {
  none: { id: 'none', name: 'Original', rarity: 'Common', price: 0, desc: 'Your colours, clean toon finish.' },
  marble: { id: 'marble', name: 'Marble Monk', rarity: 'Rare', price: 200, desc: 'Carved white stone with dark veins. Kicks up dust.' },
  neon: { id: 'neon', name: 'Neon Runner', rarity: 'Epic', price: 300, desc: 'Midnight body, scrolling green circuit light, spark trail.' },
  frost: { id: 'frost', name: 'Frostbite', rarity: 'Epic', price: 300, desc: 'Glacier ice that glints as you move. Snow drifts off you.' },
  toxic: { id: 'toxic', name: 'Toxic Slime', rarity: 'Epic', price: 300, desc: 'Bubbling green goo that drips everywhere.' },
  holo: { id: 'holo', name: 'Hologram', rarity: 'Legendary', price: 500, desc: 'See-through light with scanlines and glitch flicker.' },
  void: { id: 'void', name: 'Voidwalker', rarity: 'Legendary', price: 500, desc: 'A body full of stars with a green event-horizon rim.' },
  prism: { id: 'prism', name: 'Prism', rarity: 'Mythic', price: 800, desc: 'Iridescent rainbow sheen that shifts with every angle.' },
  creator: { id: 'creator', name: 'Founder', rarity: 'Creator', price: 0, desc: 'Creator only. Pearl and gold light, a crown halo and orbiting runes.', creator: true },
};
export const SKIN_LIST = Object.values(SKINS);

export type EmoteId = 'wave' | 'cheer' | 'gg' | 'huss' | 'bow' | 'flex' | 'spin' | 'dance' | 'nap' | 'meditate' | 'crown';
export interface EmoteDef { id: EmoteId; name: string; rarity: CosRarity; price: number; dur: number; loop?: boolean; bubble: string; creator?: boolean }
export const EMOTES: Record<EmoteId, EmoteDef> = {
  wave: { id: 'wave', name: 'Wave', rarity: 'Common', price: 0, dur: 2.2, bubble: 'hey!' },
  cheer: { id: 'cheer', name: 'Cheer', rarity: 'Common', price: 0, dur: 2.4, bubble: 'YES!' },
  gg: { id: 'gg', name: 'GG', rarity: 'Common', price: 0, dur: 2.0, bubble: 'GG' },
  huss: { id: 'huss', name: 'HUSS!', rarity: 'Rare', price: 60, dur: 2.0, bubble: 'HUSS!' },
  bow: { id: 'bow', name: 'Respect', rarity: 'Rare', price: 60, dur: 2.2, bubble: '...' },
  flex: { id: 'flex', name: 'Flex', rarity: 'Rare', price: 80, dur: 2.4, bubble: 'too easy' },
  spin: { id: 'spin', name: 'Tornado', rarity: 'Epic', price: 120, dur: 2.0, bubble: 'wheee' },
  dance: { id: 'dance', name: 'Huss Shuffle', rarity: 'Epic', price: 150, dur: 8, loop: true, bubble: '♪' },
  nap: { id: 'nap', name: 'Power Nap', rarity: 'Epic', price: 120, dur: 10, loop: true, bubble: 'zzz' },
  meditate: { id: 'meditate', name: 'Ascend', rarity: 'Legendary', price: 250, dur: 10, loop: true, bubble: 'om' },
  crown: { id: 'crown', name: 'Coronation', rarity: 'Creator', price: 0, dur: 3.2, bubble: 'bow down', creator: true },
};
export const EMOTE_LIST = Object.values(EMOTES);
export const BOT_EMOTES: EmoteId[] = ['cheer', 'gg', 'flex', 'spin', 'huss', 'wave', 'dance'];

/** The game's creator. In the standalone build, a profile named this gets everything. */
export const CREATOR_NAME = 'azado';
export const isCreatorName = (name: string) => name.trim().toLowerCase() === CREATOR_NAME;
