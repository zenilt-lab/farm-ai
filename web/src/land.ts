/** What the government's district farm plans say about soil and water. Used only as a first guess, which the farmer confirms. */
import type { LatLng } from './geo';
import { distanceM } from './geo';
import type { Language } from './types';
import { loadPlaces } from './places';

export type Soil = 'black_cotton' | 'loamy' | 'clay_loam' | 'sandy_loam' | 'alluvial' | 'red_soil';
export type WaterSource = 'borewell' | 'open_well' | 'canal' | 'farm_pond' | 'rainfed';

export interface District {
  name: Record<Language, string>;
  /** The most common soil and its share of the land in percent. Empty when the plan gives no clear answer. */
  soil?: [Soil, number];
  /** What waters most of the irrigated land, in percent */
  water?: [WaterSource, number];
  talukas: string;
}

// Source: ICAR-CRIDA district agriculture contingency plans for Gujarat (2011 to 2016), tables 1.4 and 1.6.
// Goradu (loamy sand to sandy loam) is "loamy" in this app. Shares below 40 percent are left out, because a guess
// would be wrong more often than right. Surat's plan says only "fine texture", which there is black clay soil.
export const DISTRICTS: District[] = [
  { name: { en: 'Ahmedabad', gu: 'અમદાવાદ', hi: 'अहमदाबाद' }, soil: ['black_cotton', 69], water: ['borewell', 45], talukas: 'Ahmadabad City,Bavla,Daskroi,Detroj-Rampura,Dhandhuka,Dholka,Mandal,Sanand,Viramgam' },
  { name: { en: 'Amreli', gu: 'અમરેલી', hi: 'अमरेली' }, soil: ['black_cotton', 67], talukas: 'Amreli,Babra,Bagasara,Dhari,Jafrabad,Khambha,Kunkavav Vadia,Lathi,Lilia,Rajula,Savar Kundla' },
  { name: { en: 'Anand', gu: 'આણંદ', hi: 'आणंद' }, soil: ['loamy', 60], talukas: 'Anand,Anklav,Borsad,Khambhat,Petlad,Sojitra,Tarapur,Umreth' },
  { name: { en: 'Aravalli', gu: 'અરવલ્લી', hi: 'अरावली' }, talukas: 'Bayad,Bhiloda,Dhansura,Malpur,Meghraj,Modasa' },
  { name: { en: 'Banaskantha', gu: 'બનાસકાંઠા', hi: 'बनासकांठा' }, soil: ['sandy_loam', 53], water: ['borewell', 75], talukas: 'Amirgadh,Bhabhar,Danta,Dantiwada,Deesa,Deodar,Dhanera,Kankrej,Palanpur,Tharad,Vadgam,Vav' },
  { name: { en: 'Bharuch', gu: 'ભરૂચ', hi: 'भरूच' }, soil: ['black_cotton', 77], water: ['open_well', 52], talukas: 'Amod,Anklesvar,Bharuch,Hansot,Jambusar,Jhagadia,Vagra,Valia' },
  { name: { en: 'Bhavnagar', gu: 'ભાવનગર', hi: 'भावनगर' }, soil: ['black_cotton', 58], water: ['open_well', 88], talukas: 'Bhavnagar,Gariadhar,Ghogha,Mahuva@72.5,Palitana,Sihor,Talaja,Umrala,Vallabhipur' },
  { name: { en: 'Botad', gu: 'બોટાદ', hi: 'बोटाद' }, talukas: 'Barwala,Botad,Gadhada,Ranpur' },
  { name: { en: 'Chhota Udepur', gu: 'છોટા ઉદેપુર', hi: 'छोटा उदेपुर' }, soil: ['black_cotton', 61], water: ['canal', 48], talukas: 'Chhota Udaipur,Jetpur Pavi,Kavant,Nasvadi,Sankheda' },
  { name: { en: 'Dahod', gu: 'દાહોદ', hi: 'दाहोद' }, talukas: 'Dahod,Devgadbaria,Dhanpur,Fatepura,Garbada,Jhalod,Limkheda' },
  { name: { en: 'Dang', gu: 'ડાંગ', hi: 'डांग' }, talukas: 'The Dangs' },
  { name: { en: 'Devbhumi Dwarka', gu: 'દેવભૂમિ દ્વારકા', hi: 'देवभूमि द्वारका' }, soil: ['black_cotton', 57], water: ['borewell', 57], talukas: 'Bhanvad,Kalyanpur,Khambhalia,Okhamandal' },
  { name: { en: 'Gandhinagar', gu: 'ગાંધીનગર', hi: 'गांधीनगर' }, water: ['borewell', 95], talukas: 'Dehgam,Gandhinagar,Kalol@73.1,Mansa' },
  { name: { en: 'Gir Somnath', gu: 'ગીર સોમનાથ', hi: 'गिर सोमनाथ' }, soil: ['black_cotton', 57], talukas: 'Kodinar,Patan-veraval,Sutrapada,Talala,Una' },
  { name: { en: 'Jamnagar', gu: 'જામનગર', hi: 'जामनगर' }, soil: ['black_cotton', 59], water: ['borewell', 44], talukas: 'Dhrol,Jamjodhpur,Jamnagar,Jodiya,Kalavad,Lalpur' },
  { name: { en: 'Junagadh', gu: 'જૂનાગઢ', hi: 'जूनागढ़' }, soil: ['black_cotton', 70], water: ['borewell', 56], talukas: 'Bhesan,Junagadh,Keshod,Malia,Manavadar,Mangrol@72,Mendarda,Vanthali,Visavadar' },
  { name: { en: 'Kheda', gu: 'ખેડા', hi: 'खेड़ा' }, soil: ['black_cotton', 83], talukas: 'Kapadvanj,Kathlal,Kheda,Mahudha,Matar,Mehmedabad,Nadiad,Thasra' },
  { name: { en: 'Kutch', gu: 'કચ્છ', hi: 'कच्छ' }, soil: ['black_cotton', 54], water: ['open_well', 57], talukas: 'Abdasa,Anjar,Bhachau,Bhuj,Gandhidham,Lakhpat,Mandvi@72,Mundra,Nakhatrana,Rapar' },
  { name: { en: 'Mahisagar', gu: 'મહીસાગર', hi: 'महीसागर' }, water: ['canal', 77], talukas: 'Balasinor,Kadana,Khanpur,Lunawada,Santrampur,Virpur' },
  { name: { en: 'Mehsana', gu: 'મહેસાણા', hi: 'मेहसाणा' }, soil: ['loamy', 61], water: ['borewell', 82], talukas: 'Becharaji,Kadi,Kheralu,Mehsana,Satlasana,Unjha,Vadnagar,Vijapur,Visnagar' },
  { name: { en: 'Morbi', gu: 'મોરબી', hi: 'मोरबी' }, soil: ['black_cotton', 65], water: ['open_well', 83], talukas: 'Halvad,Maliya,Morbi,Tankara,Wankaner' },
  { name: { en: 'Narmada', gu: 'નર્મદા', hi: 'नर्मदा' }, water: ['canal', 59], talukas: 'Dediapada,Nandod,Sagbara,Tilakwada' },
  { name: { en: 'Navsari', gu: 'નવસારી', hi: 'नवसारी' }, soil: ['black_cotton', 69], water: ['canal', 45], talukas: 'Bansda,Chikhli,Gandevi,Jalalpore,Navsari' },
  { name: { en: 'Panchmahal', gu: 'પંચમહાલ', hi: 'पंचमहल' }, water: ['open_well', 68], talukas: 'Ghoghamba,Godhra,Halol,Jambughoda,Kalol,Morwa (hadaf),Shehera' },
  { name: { en: 'Patan', gu: 'પાટણ', hi: 'पाटन' }, soil: ['black_cotton', 45], water: ['borewell', 84], talukas: 'Chanasma,Harij,Patan,Radhanpur,Sami,Santalpur,Sidhpur,Vagdod' },
  { name: { en: 'Porbandar', gu: 'પોરબંદર', hi: 'पोरबंदर' }, soil: ['black_cotton', 99], water: ['open_well', 69], talukas: 'Kutiyana,Porbandar,Ranavav' },
  { name: { en: 'Rajkot', gu: 'રાજકોટ', hi: 'राजकोट' }, soil: ['black_cotton', 69], water: ['open_well', 54], talukas: 'Dhoraji,Gondal,Jamkandorna,Jasdan,Jetpur,Kotda Sangani,Lodhika,Paddhari,Rajkot,Upleta' },
  { name: { en: 'Sabarkantha', gu: 'સાબરકાંઠા', hi: 'साबरकांठा' }, soil: ['black_cotton', 56], water: ['open_well', 51], talukas: 'Himatnagar,Idar,Khedbrahma,Prantij,Talod,Vadali,Vijaynagar' },
  { name: { en: 'Surat', gu: 'સુરત', hi: 'सूरत' }, soil: ['black_cotton', 98], water: ['canal', 66], talukas: 'Bardoli,Chorasi,Kamrej,Mahuva,Mandvi,Mangrol,Olpad,Palsana,Surat City,Umarpada' },
  { name: { en: 'Surendranagar', gu: 'સુરેન્દ્રનગર', hi: 'सुरेंद्रनगर' }, soil: ['black_cotton', 61], water: ['borewell', 75], talukas: 'Chotila,Chuda,Dasada,Dhrangadhra,Lakhtar,Limbdi,Muli,Sayla,Wadhwan' },
  { name: { en: 'Tapi', gu: 'તાપી', hi: 'तापी' }, soil: ['black_cotton', 44], talukas: 'Nizar,Songadh,Uchchhal,Valod,Vyara' },
  { name: { en: 'Vadodara', gu: 'વડોદરા', hi: 'वडोदरा' }, soil: ['black_cotton', 69], water: ['open_well', 76], talukas: 'Dabhoi,Karjan,Padra,Savli,Sinor,Vadodara,Vaghodia' },
  { name: { en: 'Valsad', gu: 'વલસાડ', hi: 'वलसाड' }, soil: ['black_cotton', 66], water: ['open_well', 52], talukas: 'Dharampur,Kaprada,Pardi,Umbergaon,Valsad' },
];

const NEAR_VILLAGE_M = 12_000;

/** Four taluka names exist twice in Gujarat. "Kalol@73.1" means the Kalol west of longitude 73.1. */
export function districtOf(taluka: string, lng: number): District | null {
  const has = (d: District) =>
    d.talukas.split(',').some((entry) => {
      const [name, westOf] = entry.split('@');
      return name === taluka && (!westOf || lng < Number(westOf));
    });
  const found = DISTRICTS.filter(has);
  return found.find((d) => d.talukas.includes(`${taluka}@`)) ?? found[0] ?? null;
}

/** The district of a farm, by its nearest village. Empty outside Gujarat. */
export async function findDistrict(at: LatLng): Promise<District | null> {
  const places = await loadPlaces();
  let best = places[0];
  let metres = Infinity;
  for (const place of places) {
    const d = distanceM(at, place.at);
    if (d < metres) [best, metres] = [place, d];
  }
  return metres <= NEAR_VILLAGE_M ? districtOf(best.area, at[1]) : null;
}
