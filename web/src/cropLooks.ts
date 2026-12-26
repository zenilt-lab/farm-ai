/** How the crops without a drawing of their own look, for the farm picture and the 3D farm */
export interface CropLook {
  shape: 'grass' | 'bush' | 'bulb';
  /** 1 is as high as wheat */
  tall: number;
  leaf: string;
  flower: string;
  /** Grain heads, pods, or what grows in the soil */
  fruit: string;
  ripe: string;
  /** The fruit grows in the soil */
  below?: boolean;
}

const LOOKS: Record<string, CropLook> = {
  rice: { shape: 'grass', tall: 0.9, leaf: '#3FBF57', flower: '#BFE38B', fruit: '#A9D26A', ripe: '#E8B93A' },
  bajra: { shape: 'grass', tall: 1.3, leaf: '#2FA84F', flower: '#D8C27A', fruit: '#9FB36A', ripe: '#A98A5B' },
  maize: { shape: 'grass', tall: 1.45, leaf: '#27A148', flower: '#F1D98A', fruit: '#A6D854', ripe: '#F7B52C' },
  castor: { shape: 'bush', tall: 1.3, leaf: '#2E9E57', flower: '#F2A9A0', fruit: '#7CB342', ripe: '#8D5B3E' },
  tur: { shape: 'bush', tall: 1.35, leaf: '#3A9A4C', flower: '#FACC15', fruit: '#8BC34A', ripe: '#A1784B' },
  soybean: { shape: 'bush', tall: 0.75, leaf: '#2EAD4F', flower: '#D8B4FE', fruit: '#8BC34A', ripe: '#C6A15B' },
  sesame: { shape: 'bush', tall: 1.05, leaf: '#3BAF5A', flower: '#FBE4F1', fruit: '#9CCC65', ripe: '#CDB26A' },
  moong: { shape: 'bush', tall: 0.65, leaf: '#34B257', flower: '#FDE047', fruit: '#8BC34A', ripe: '#4B3F33' },
  chickpea: { shape: 'bush', tall: 0.6, leaf: '#4CAF72', flower: '#E9A8F2', fruit: '#A5D66B', ripe: '#D2B06A' },
  mustard: { shape: 'bush', tall: 1.2, leaf: '#3FA65A', flower: '#FFD60A', fruit: '#A3CF62', ripe: '#D9A935' },
  cumin: { shape: 'bush', tall: 0.5, leaf: '#6CC17A', flower: '#FBD5E5', fruit: '#B6C77A', ripe: '#B08D57' },
  onion: { shape: 'bulb', tall: 0.8, leaf: '#2FA866', flower: '#FFFFFF', fruit: '#E07AA6', ripe: '#C2417C' },
  garlic: { shape: 'bulb', tall: 0.8, leaf: '#4DB07A', flower: '#FFFFFF', fruit: '#F3ECF7', ripe: '#EDE3F2' },
  potato: { shape: 'bush', tall: 0.7, leaf: '#2F9F4B', flower: '#F5F3FF', fruit: '#D9B36C', ripe: '#C99A4B', below: true },
};

export const lookOf = (cropId: string): CropLook | undefined => LOOKS[cropId];
