// Cosmetic catalog (earned coins only; no gameplay advantage).
import { EMOTE_LIST, SKIN_LIST, type CosRarity } from './cosmetics';

export interface ShopItem { id: string; name: string; price: number; kind: 'color' | 'character' | 'hair' | 'skin' | 'emote'; value: string | number; level?: number; rarity?: CosRarity; creator?: boolean; desc?: string }
export const SHOP: ShopItem[] = [
  { id: 'char0', name: 'Aoi', price: 0, kind: 'character', value: 0 },
  { id: 'char1', name: 'Takeshi', price: 0, kind: 'character', value: 1 },
  { id: 'char2', name: 'Mika', price: 0, kind: 'character', value: 2, level: 2 },
  { id: 'char3', name: 'Goro', price: 0, kind: 'character', value: 3, level: 3 },
  { id: 'char4', name: 'Kage', price: 0, kind: 'character', value: 4, level: 4 },
  { id: 'hair0', name: 'Signature', price: 0, kind: 'hair', value: 0 },
  { id: 'hair1', name: 'Bare', price: 0, kind: 'hair', value: 1 },
  { id: 'hair2', name: 'Huss Band', price: 60, kind: 'hair', value: 2 },
  { id: 'hair3', name: 'Crest', price: 80, kind: 'hair', value: 3 },
  { id: 'hair4', name: 'Halo', price: 120, kind: 'hair', value: 4 },
  { id: 'col_green', name: 'Huss Green', price: 0, kind: 'color', value: '#A8E66A' },
  { id: 'col_white', name: 'Snow', price: 0, kind: 'color', value: '#F3F6F2' },
  { id: 'col_dark', name: 'Forest Night', price: 0, kind: 'color', value: '#202720' },
  { id: 'col_teal', name: 'Lagoon', price: 50, kind: 'color', value: '#7FD1C1' },
  { id: 'col_gold', name: 'Sun Gold', price: 80, kind: 'color', value: '#F2C14E' },
  { id: 'col_coral', name: 'Coral', price: 80, kind: 'color', value: '#E6896A' },
  { id: 'col_sky', name: 'Sky', price: 100, kind: 'color', value: '#9FD8FF' },
  { id: 'col_lilac', name: 'Lilac', price: 150, kind: 'color', value: '#C59BEB' },
  ...SKIN_LIST.map((k): ShopItem => ({ id: `skin_${k.id}`, name: k.name, price: k.price, kind: 'skin', value: k.id, rarity: k.rarity, creator: k.creator, desc: k.desc })),
  ...EMOTE_LIST.map((e): ShopItem => ({ id: `emote_${e.id}`, name: e.name, price: e.price, kind: 'emote', value: e.id, rarity: e.rarity, creator: e.creator })),
];
/** Items everyone owns from the start. */
export const FREE_ITEMS = () => SHOP.filter((s) => s.price === 0 && !s.level && !s.creator).map((s) => s.id);
