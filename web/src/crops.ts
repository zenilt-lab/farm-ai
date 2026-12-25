import type { Language } from './types';

export const CROP_NAMES: Record<string, Record<Language, string>> = {
  wheat: { en: 'Wheat', gu: 'ઘઉં', hi: 'गेहूं' },
  groundnut: { en: 'Groundnut', gu: 'મગફળી', hi: 'मूंगफली' },
  cotton: { en: 'Cotton', gu: 'કપાસ', hi: 'कपास' },
  tomato: { en: 'Tomato', gu: 'ટામેટા', hi: 'टमाटर' },
};
