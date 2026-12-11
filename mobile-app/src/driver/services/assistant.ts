/**
 * Rule-based multilingual assistant (English / Hindi / Marathi, incl. romanised Hindi).
 * It only explains and navigates. It NEVER submits an SOS or contacts a provider by itself.
 * A cloud NLU / LLM can replace detectIntent() later without changing the screen.
 */
import type { Lang } from '../types';
import type { MainStackParams } from '../navigation/types';

export type Intent = 'SOS' | 'HOW_SOS' | 'TYRE' | 'MECHANIC' | 'FOOD' | 'STATUS' | 'TRUCK' | 'PROFILE' | 'HISTORY' | 'ROUTE' | 'SAFETY' | 'GREETING' | 'UNKNOWN';

const KW: Record<Exclude<Intent, 'UNKNOWN' | 'HOW_SOS'>, string[]> = {
  STATUS: ['where is my mechanic', 'status', 'where is', 'track', 'kahan hai', 'kaha hai', 'कहाँ है', 'कहां है', 'स्टेटस', 'कुठे आहे', 'कुठे', 'स्थिती'],
  TYRE: ['tyre', 'tire', 'puncture', 'burst', 'tayar', 'टायर', 'पंक्चर', 'फटा', 'फट गया', 'फुटला', 'पंचर'],
  SOS: ['sos', 'breakdown', 'break down', 'broke down', 'not starting', 'emergency', 'stuck', 'kharab', 'band pad', 'खराब', 'ब्रेकडाउन', 'बंद पड', 'बिघड', 'इमरजेंसी', 'आपत्कालीन', 'आपातकालीन', 'अडकलो', 'फंस'],
  MECHANIC: ['mechanic', 'repair', 'garage', 'mistri', 'मैकेनिक', 'मिस्त्री', 'मेकॅनिक', 'दुरुस्ती', 'गैरेज', 'गॅरेज'],
  FOOD: ['food', 'eat', 'hungry', 'dhaba', 'restaurant', 'khana', 'खाना', 'भूख', 'ढाबा', 'जेवण', 'भूक', 'हॉटेल', 'होटल'],
  ROUTE: ['route', 'on the way', 'raste', 'रास्ते', 'मार्ग', 'रस्त्यावर'],
  TRUCK: ['truck', 'gaadi', 'vehicle', 'ट्रक', 'गाड़ी', 'गाडी'],
  PROFILE: ['profile', 'licence', 'license', 'kyc', 'प्रोफ़ाइल', 'लाइसेंस', 'परवाना', 'प्रोफाइल'],
  HISTORY: ['history', 'old request', 'past', 'पुराने', 'इतिहास', 'जुने'],
  SAFETY: ['sleep', 'tired', 'rest', 'unsafe', 'नींद', 'थक', 'आराम', 'झोप', 'थकवा'],
  GREETING: ['hello', 'hi', 'namaste', 'namaskar', 'नमस्ते', 'नमस्कार'],
};
const HOW = ['how', 'kaise', 'कैसे', 'कसे', 'कसा'];

const escapeRe = (k: string) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD = '\\p{L}\\p{M}\\p{N}';
const matchers = new Map<string, RegExp>();
/**
 * A keyword must start at a word start, so "weather" does not match "eat". English keywords may also end a word
 * with a plural / verb ending ("tyres", "puncture", "eating"); Hindi and Marathi keywords are stems and may take
 * any ending (Devanagari has no \b, so letters and combining marks count as word characters).
 */
function matchesKeyword(text: string, keyword: string): boolean {
  let re = matchers.get(keyword);
  if (!re) {
    const latin = /^[\x20-\x7e]+$/.test(keyword);
    re = new RegExp(`(?<![${WORD}])${escapeRe(keyword)}${latin ? `(?:s|es|ed|d|ing)?(?![${WORD}])` : ''}`, 'u');
    matchers.set(keyword, re);
  }
  return re.test(text);
}

export function detectIntent(text: string): Intent {
  const s = text.toLowerCase().trim();
  if (!s) return 'UNKNOWN';
  const has = (list: string[]) => list.some((k) => matchesKeyword(s, k));
  if (has(KW.STATUS)) return 'STATUS';
  if (has(HOW) && has(KW.SOS)) return 'HOW_SOS';
  if (has(KW.TYRE)) return 'TYRE';
  if (has(KW.SOS)) return 'SOS';
  for (const i of ['MECHANIC', 'FOOD', 'ROUTE', 'TRUCK', 'PROFILE', 'HISTORY', 'SAFETY'] as const) {
    if (has(KW[i])) return i;
  }
  // Greetings must match whole words ("hi" must not match "this" or "which").
  const words = s.split(/[\s,.!?]+/);
  if (KW.GREETING.some((g) => words.includes(g))) return 'GREETING';
  return 'UNKNOWN';
}

type Reply = Record<Lang, string>;
export const REPLIES: Record<Exclude<Intent, 'STATUS'>, Reply> = {
  SOS: {
    en: 'I am sorry your truck broke down. Stop safely and switch on hazard lights. Tap "Open Emergency SOS" to choose the problem and send your request with your location. I will not send it without you.',
    hi: 'आपका ट्रक खराब हुआ है। ट्रक सुरक्षित रोकें और हैज़र्ड लाइट चालू करें। "Emergency SOS खोलें" दबाएँ, समस्या चुनें और अपनी लोकेशन के साथ अनुरोध भेजें। मैं आपकी अनुमति के बिना अनुरोध नहीं भेजूँगा।',
    mr: 'तुमचा ट्रक बंद पडला आहे. ट्रक सुरक्षित थांबवा आणि हॅझर्ड लाइट लावा. "Emergency SOS उघडा" दाबा, अडचण निवडा आणि ठिकाणासह विनंती पाठवा. मी तुमच्या परवानगीशिवाय विनंती पाठवणार नाही.',
  },
  HOW_SOS: {
    en: 'To raise an SOS: 1) Tap the red Emergency SOS card on Home. 2) Allow location. 3) Choose the problem. 4) Add photos if you can. 5) Tap SEND SOS REQUEST. If there is no internet, the app saves it and lets you send an SMS.',
    hi: 'SOS भेजने के लिए: 1) होम पर लाल Emergency SOS दबाएँ। 2) लोकेशन की अनुमति दें। 3) समस्या चुनें। 4) हो सके तो फ़ोटो जोड़ें। 5) SOS अनुरोध भेजें दबाएँ। इंटरनेट न हो तो ऐप इसे सहेजता है और SMS भेजने का विकल्प देता है।',
    mr: 'SOS पाठवण्यासाठी: 1) होमवरील लाल Emergency SOS दाबा. 2) ठिकाणाची परवानगी द्या. 3) अडचण निवडा. 4) शक्य असल्यास फोटो जोडा. 5) SOS विनंती पाठवा दाबा. इंटरनेट नसल्यास अ‍ॅप ती जतन करते आणि SMS पाठवण्याचा पर्याय देते.',
  },
  TYRE: {
    en: 'For a tyre burst, open the Tyre Burst form. Enter the tyre size, how many tyres, and whether you need fitting help. Tyre shops are not connected to the app yet, so call a nearby shop from the tyre shops list to check stock and price.',
    hi: 'टायर फटने पर Tyre Burst फ़ॉर्म खोलें। टायर का साइज़, कितने टायर चाहिए और फिटिंग मदद चाहिए या नहीं, भरें। टायर दुकानें अभी ऐप से जुड़ी नहीं हैं, इसलिए स्टॉक और कीमत जानने के लिए सूची से पास की दुकान को कॉल करें।',
    mr: 'टायर फुटल्यास Tyre Burst फॉर्म उघडा. टायरचा आकार, किती टायर हवेत आणि फिटिंग मदत हवी का ते भरा. टायर दुकाने अजून अ‍ॅपशी जोडलेली नाहीत, त्यामुळे स्टॉक आणि किंमत विचारण्यासाठी यादीतील जवळच्या दुकानाला कॉल करा.',
  },
  MECHANIC: {
    en: 'I can show mechanics near your location. Open "Find Mechanic" to see distance, skills and contact numbers.',
    hi: 'मैं आपके पास के मैकेनिक दिखा सकता हूँ। दूरी, काम और फ़ोन नंबर देखने के लिए "मैकेनिक खोजें" खोलें।',
    mr: 'मी तुमच्या जवळचे मेकॅनिक दाखवू शकतो. अंतर, कौशल्य आणि फोन नंबर पाहण्यासाठी "मेकॅनिक शोधा" उघडा.',
  },
  FOOD: {
    en: 'Open "Food Nearby" to see dhabas and restaurants near you. You can filter by cuisine like Maharashtrian, Punjabi or South Indian.',
    hi: 'पास के ढाबे और होटल देखने के लिए "पास में खाना" खोलें। आप पंजाबी, दक्षिण भारतीय जैसे खाने से फ़िल्टर कर सकते हैं।',
    mr: 'जवळचे ढाबे आणि हॉटेल पाहण्यासाठी "जवळ जेवण" उघडा. तुम्ही महाराष्ट्रीयन, पंजाबी असे पर्याय निवडू शकता.',
  },
  ROUTE: {
    en: 'Use the Route planner: enter where you are going and I will list food, mechanics and tyre shops along the way.',
    hi: 'रूट प्लानर खोलें: जहाँ जा रहे हैं वह डालें, रास्ते के ढाबे, मैकेनिक और टायर दुकानें दिखेंगी।',
    mr: 'रूट प्लॅनर उघडा: तुम्ही कुठे जात आहात ते टाका, रस्त्यावरील जेवण, मेकॅनिक आणि टायर दुकाने दिसतील.',
  },
  TRUCK: { en: 'You can add or edit your truck and tyre details in My Trucks.', hi: 'आप "मेरे ट्रक" में ट्रक और टायर की जानकारी जोड़ या बदल सकते हैं।', mr: '"माझे ट्रक" मध्ये ट्रक आणि टायरची माहिती जोडा किंवा बदला.' },
  PROFILE: { en: 'Your licence and verification status are in Profile → Driving licence.', hi: 'आपका लाइसेंस और सत्यापन स्थिति प्रोफ़ाइल → ड्राइविंग लाइसेंस में है।', mr: 'तुमचा परवाना आणि पडताळणी स्थिती प्रोफाइल → ड्रायव्हिंग लायसन्स मध्ये आहे.' },
  HISTORY: { en: 'All your requests are in the My Services tab.', hi: 'आपके सभी अनुरोध "मेरी सेवाएँ" टैब में हैं।', mr: 'तुमच्या सर्व विनंत्या "माझ्या सेवा" टॅबमध्ये आहेत.' },
  SAFETY: {
    en: 'If you feel sleepy, stop at a safe place and rest. You can set a rest-break reminder in Safety & rest reminders.',
    hi: 'नींद आ रही हो तो सुरक्षित जगह रुककर आराम करें। "सुरक्षा और आराम रिमाइंडर" में रिमाइंडर लगा सकते हैं।',
    mr: 'झोप येत असल्यास सुरक्षित ठिकाणी थांबून आराम करा. "सुरक्षा व विश्रांती स्मरणपत्र" मध्ये स्मरणपत्र लावा.',
  },
  GREETING: { en: 'Hello! How can I help you? You can ask about SOS, tyre burst, mechanics or food.', hi: 'नमस्ते! मैं कैसे मदद करूँ? SOS, टायर, मैकेनिक या खाने के बारे में पूछें।', mr: 'नमस्कार! मी कशी मदत करू? SOS, टायर, मेकॅनिक किंवा जेवणाबद्दल विचारा.' },
  UNKNOWN: {
    en: 'Sorry, I did not understand. Try: "Find a mechanic nearby", "My truck tyre has burst", "Show nearby food places" or "Where is my mechanic?"',
    hi: 'माफ़ कीजिए, मैं समझ नहीं पाया। ऐसे पूछें: "पास में मैकेनिक", "टायर फट गया", "पास में खाना" या "मेरा मैकेनिक कहाँ है?"',
    mr: 'माफ करा, मला समजले नाही. असे विचारा: "जवळ मेकॅनिक", "टायर फुटला", "जवळ जेवण" किंवा "माझा मेकॅनिक कुठे आहे?"',
  },
};

export interface AssistantAction {
  label: string;
  route: keyof MainStackParams;
  danger?: boolean;
}

export const ACTIONS: Partial<Record<Intent, AssistantAction[]>> = {
  SOS: [{ label: 'Open Emergency SOS', route: 'Sos', danger: true }],
  HOW_SOS: [{ label: 'Open Emergency SOS', route: 'Sos', danger: true }],
  TYRE: [{ label: 'Open Tyre Burst form', route: 'TyreBurst', danger: true }, { label: 'See tyre shops', route: 'TyreShops' }],
  MECHANIC: [{ label: 'Find Mechanic', route: 'Mechanics' }],
  FOOD: [{ label: 'Food Nearby', route: 'Food' }],
  ROUTE: [{ label: 'Route planner', route: 'RoutePlanner' }],
  TRUCK: [{ label: 'My trucks', route: 'Trucks' }],
  PROFILE: [{ label: 'Driving licence', route: 'Licence' }],
  SAFETY: [{ label: 'Safety & rest reminders', route: 'Safety' }],
};

export const EXAMPLES: Record<Lang, string[]> = {
  en: ['Find a mechanic nearby', 'My truck tyre has burst', 'Show nearby food places', 'Where is my mechanic?', 'How do I raise an SOS?'],
  hi: ['पास में मैकेनिक दिखाओ', 'मेरे ट्रक का टायर फट गया', 'पास में खाना', 'मेरा मैकेनिक कहाँ है?'],
  mr: ['जवळ मेकॅनिक दाखवा', 'माझ्या ट्रकचा टायर फुटला', 'जवळ जेवण', 'माझा मेकॅनिक कुठे आहे?'],
};
