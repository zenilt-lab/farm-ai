import React, { createContext, useContext, useState } from 'react';
import type { AreaUnit, Language } from './types';

const HA_TO_ACRE = 2.47105;
const HA_TO_BIGHA = 6.1776; // Standard Gujarat vigha

const DICT: Record<Language, Record<string, string>> = {
  en: {
    appName: 'FARM AI',
    tagline: 'Simple season planning from soil to mandi',
    home: 'Home',
    map: 'Map',
    soil: 'Soil',
    crops: 'Crops',
    plan: 'Plan',
    health: 'Health',
    harvest: 'Harvest',
    alerts: 'Alerts',
    speak: 'Speak',
    demoBtn: 'Try Demo Farmer (Rameshbhai)',
    signIn: 'Sign In',
    register: 'Create Account',
    todayTasks: "Today's Tasks",
    markDonePhoto: 'Done with Photo',
    shareFamily: 'Share with Family / Worker',
    organicFirst: 'Organic First',
    inorganicFallback: 'Chemical (Last Resort Only)',
    verifiedRule: 'Verified Rule',
    estimateOnly: 'Estimate Only',
    liveFeed: 'LIVE',
    simulated: 'SIMULATED',
    askPlaceholder: 'Ask about today’s task, rain, fertilizer, leaf spots...',
    listening: 'Listening...',
    noFarmYet: 'Start by mapping your farm boundary.',
    mapFarmCta: 'Map My Farm',
    autoWeatherPivot: 'Auto Weather Pivot',
    simulateRain: 'Rain Pivot',
    simulateHeat: 'Heat Pivot',
    movedBecause: 'Moved because',
    addTreatment: 'Add Organic Treatment to Today',
    whyThisCrop: 'Why this crop?',
    expectedProfit: 'Est. Profit Range',
    waterNeeded: 'Water Needed',
    risk: 'Risk',
    chooseCrop: 'Create Season Plan',
    save: 'Save',
    refresh: 'Refresh',
    logout: 'Sign out',
  },
  gu: {
    appName: 'FARM AI',
    tagline: 'માટીથી મંડી સુધી સરળ ખેતી આયોજન',
    home: 'હોમ',
    map: 'નકશો',
    soil: 'માટી',
    crops: 'પાક',
    plan: 'પ્લાન',
    health: 'આરોગ્ય',
    harvest: 'ઉપજ',
    alerts: 'એલર્ટ',
    speak: 'બોલો',
    demoBtn: 'ડેમો ખેડૂતથી શરૂ કરો (રમેશભાઈ)',
    signIn: 'લોગિન',
    register: 'નવું ખાતું બનાવો',
    todayTasks: 'આજના કામ',
    markDonePhoto: 'ફોટો સાથે પૂર્ણ',
    shareFamily: 'પરિવાર/મજૂરને મોકલો',
    organicFirst: 'પહેલાં ઓર્ગેનિક ઉપાય',
    inorganicFallback: 'રાસાયણિક (છેલ્લો ઉપાય)',
    verifiedRule: 'પ્રમાણિત નિયમ',
    estimateOnly: 'ફક્ત અંદાજ',
    liveFeed: 'લાઇવ',
    simulated: 'સિમ્યુલેટેડ',
    askPlaceholder: 'આજનું કામ, વરસાદ, ખાતર કે રોગ વિશે પૂછો...',
    listening: 'સાંભળી રહ્યા છીએ...',
    noFarmYet: 'શરૂ કરવા તમારા ખેતરની હદ નકશામાં બનાવો.',
    mapFarmCta: 'ખેતર મેપ કરો',
    autoWeatherPivot: 'હવામાન મુજબ બદલો',
    simulateRain: 'વરસાદ પિવોટ',
    simulateHeat: 'ગરમી પિવોટ',
    movedBecause: 'બદલવાનું કારણ',
    addTreatment: 'ઓર્ગેનિક ઉપાય આજના કામમાં ઉમેરો',
    whyThisCrop: 'આ પાક કેમ?',
    expectedProfit: 'અંદાજિત નફો',
    waterNeeded: 'પાણીની જરૂર',
    risk: 'જોખમ',
    chooseCrop: 'સીઝન પ્લાન બનાવો',
    save: 'સેવ કરો',
    refresh: 'રીફ્રેશ',
    logout: 'બહાર નીકળો',
  },
  hi: {
    appName: 'FARM AI',
    tagline: 'मिट्टी से मंडी तक आसान खेती योजना',
    home: 'होम',
    map: 'नक्शा',
    soil: 'मिट्टी',
    crops: 'फसल',
    plan: 'प्लान',
    health: 'स्वास्थ्य',
    harvest: 'उपज',
    alerts: 'अलर्ट',
    speak: 'बोलें',
    demoBtn: 'डेमो किसान आज़माएं (रमेशभाई)',
    signIn: 'लॉगिन',
    register: 'नया खाता बनाएं',
    todayTasks: 'आज के काम',
    markDonePhoto: 'फोटो के साथ पूर्ण',
    shareFamily: 'परिवार/मज़दूर को भेजें',
    organicFirst: 'पहले जैविक उपाय',
    inorganicFallback: 'रासायनिक (अंतिम विकल्प)',
    verifiedRule: 'सत्यापित नियम',
    estimateOnly: 'केवल अनुमान',
    liveFeed: 'लाइव',
    simulated: 'सिम्युलेटेड',
    askPlaceholder: 'आज का काम, बारिश, खाद या पत्ती रोग के बारे में पूछें...',
    listening: 'सुन रहे हैं...',
    noFarmYet: 'शुरू करने के लिए अपने खेत की सीमा नक्शे पर बनाएं।',
    mapFarmCta: 'खेत मैप करें',
    autoWeatherPivot: 'मौसम अनुसार बदलें',
    simulateRain: 'बारिश पिवोट',
    simulateHeat: 'गर्मी पिवोट',
    movedBecause: 'बदलने का कारण',
    addTreatment: 'आज के काम में जैविक उपचार जोड़ें',
    whyThisCrop: 'यह फसल क्यों?',
    expectedProfit: 'अनुमानित लाभ',
    waterNeeded: 'पानी की जरूरत',
    risk: 'जोखिम',
    chooseCrop: 'सीज़न प्लान बनाएं',
    save: 'सेव करें',
    refresh: 'रिफ्रेश',
    logout: 'लॉगआउट',
  },
};

interface I18nCtxValue {
  lang: Language;
  setLang: (l: Language) => void;
  unit: AreaUnit;
  setUnit: (u: AreaUnit) => void;
  t: (key: string) => string;
  formatArea: (ha: number) => string;
}

const I18nCtx = createContext<I18nCtxValue>({
  lang: 'en',
  setLang: () => {},
  unit: 'bigha',
  setUnit: () => {},
  t: (k) => k,
  formatArea: (ha) => `${ha} ha`,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(
    () => (localStorage.getItem('farmai_lang') as Language) || 'en'
  );
  const [unit, setUnitState] = useState<AreaUnit>(
    () => (localStorage.getItem('farmai_unit') as AreaUnit) || 'bigha'
  );

  const setLang = (l: Language) => {
    setLangState(l);
    localStorage.setItem('farmai_lang', l);
  };
  const setUnit = (u: AreaUnit) => {
    setUnitState(u);
    localStorage.setItem('farmai_unit', u);
  };

  const t = (key: string) => DICT[lang]?.[key] || DICT.en[key] || key;

  const formatArea = (ha: number) => {
    if (!ha || Number.isNaN(ha)) return `0 ${unit}`;
    if (unit === 'bigha') return `${(ha * HA_TO_BIGHA).toFixed(2)} bigha`;
    if (unit === 'acre') return `${(ha * HA_TO_ACRE).toFixed(2)} acre`;
    return `${ha.toFixed(2)} ha`;
  };

  return (
    <I18nCtx.Provider value={{ lang, setLang, unit, setUnit, t, formatArea }}>
      {children}
    </I18nCtx.Provider>
  );
}

export function useI18n() {
  return useContext(I18nCtx);
}
