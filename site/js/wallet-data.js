// Cards, the currencies they earn, and where those currencies transfer.
// Transfer partners checked against Thrifty Traveler's chart, updated 13 Nov 2026.

export const CURRENCIES = {
  ur: { name: 'Chase Ultimate Rewards', short: 'UR' },
  mr: { name: 'American Express Membership Rewards', short: 'MR' },
  ty: { name: 'Citi ThankYou Rewards', short: 'TY' },
  c1: { name: 'Capital One Miles', short: 'C1' },
  bt: { name: 'Bilt Rewards', short: 'BT' },
  wf: { name: 'Wells Fargo Rewards', short: 'WF' },
  ua: { name: 'United MileagePlus', short: 'UA', airline: 'UA' },
  wn: { name: 'Southwest Rapid Rewards', short: 'WN', airline: 'WN' },
  dl: { name: 'Delta SkyMiles', short: 'DL', airline: 'DL' },
  aa: { name: 'American AAdvantage', short: 'AA', airline: 'AA' },
  b6: { name: 'JetBlue TrueBlue', short: 'B6', airline: 'B6' },
  as: { name: 'Atmos Rewards (Alaska, Hawaiian)', short: 'AS', airline: 'AS' },
  f9: { name: 'Frontier Miles', short: 'F9', airline: 'F9' },
  hy: { name: 'World of Hyatt', short: 'HY', hotel: true },
};

export const ISSUERS = [
  { id: 'chase', name: 'Chase', cards: [
    { id: 'csr', name: 'Chase Sapphire Reserve', cur: 'ur', hyatt: 1 },
    { id: 'csp', name: 'Chase Sapphire Preferred', cur: 'ur', hyatt: 0.75 },
    { id: 'cip', name: 'Chase Ink Business Preferred', cur: 'ur', hyatt: 0.75 },
    { id: 'csrb', name: 'Chase Sapphire Reserve for Business', cur: 'ur', hyatt: 1 },
    { id: 'cfu', name: 'Chase Freedom Unlimited', cur: 'ur', note: 'Transfers once moved to a Sapphire or Ink Preferred' },
    { id: 'uaexp', name: 'United Explorer Card', cur: 'ua' },
    { id: 'wnprio', name: 'Southwest Rapid Rewards Priority', cur: 'wn' },
    { id: 'hyatt', name: 'World of Hyatt Credit Card', cur: 'hy' },
  ] },
  { id: 'amex', name: 'American Express', cards: [
    { id: 'plat', name: 'The Platinum Card from American Express', cur: 'mr' },
    { id: 'gold', name: 'American Express Gold Card', cur: 'mr' },
    { id: 'bplat', name: 'The Business Platinum Card from American Express', cur: 'mr' },
    { id: 'bgold', name: 'American Express Business Gold Card', cur: 'mr' },
    { id: 'bbp', name: 'Amex Blue Business Plus', cur: 'mr' },
    { id: 'dlres', name: 'Delta SkyMiles Reserve', cur: 'dl' },
    { id: 'dlgold', name: 'Delta SkyMiles Gold', cur: 'dl' },
  ] },
  { id: 'citi', name: 'Citi', cards: [
    { id: 'strp', name: 'Citi Strata Premier', cur: 'ty' },
    { id: 'stre', name: 'Citi Strata Elite', cur: 'ty' },
    { id: 'dc', name: 'Citi Double Cash', cur: 'ty', note: 'Full transfers need a Strata card' },
    { id: 'aaexec', name: 'Citi AAdvantage Executive', cur: 'aa' },
    { id: 'aaplat', name: 'Citi AAdvantage Platinum Select', cur: 'aa' },
  ] },
  { id: 'capone', name: 'Capital One', cards: [
    { id: 'vx', name: 'Capital One Venture X', cur: 'c1' },
    { id: 'v', name: 'Capital One Venture Rewards', cur: 'c1' },
    { id: 'vxb', name: 'Capital One Venture X Business', cur: 'c1' },
  ] },
  { id: 'cardless', name: 'Cardless (Bilt)', cards: [
    { id: 'biltb', name: 'Bilt Blue Card', cur: 'bt' },
    { id: 'bilto', name: 'Bilt Obsidian Card', cur: 'bt' },
    { id: 'biltp', name: 'Bilt Palladium Card', cur: 'bt' },
  ] },
  { id: 'wf', name: 'Wells Fargo', cards: [
    { id: 'wfaj', name: 'Wells Fargo Autograph Journey', cur: 'wf' },
    { id: 'wfa', name: 'Wells Fargo Autograph', cur: 'wf' },
  ] },
  { id: 'other', name: 'Other airline cards', cards: [
    { id: 'asvisa', name: 'Atmos Rewards Visa (Alaska)', cur: 'as' },
    { id: 'b6card', name: 'JetBlue Card', cur: 'b6' },
    { id: 'f9card', name: 'Frontier Airlines World Mastercard', cur: 'f9' },
  ] },
];

// Bank currency -> programs, with how many program points one bank point becomes.
export const TRANSFERS = {
  ur: { 'Aer Lingus AerClub': 1, 'Air Canada Aeroplan': 1, 'Air France-KLM Flying Blue': 1, 'British Airways Club (Avios)': 1,
    'Cathay Pacific Asia Miles': 1, 'Iberia Club (Avios)': 1, b6: 1, 'Qantas Frequent Flyer': 1, 'Singapore Airlines KrisFlyer': 1,
    wn: 1, ua: 1, 'Virgin Atlantic Flying Club': 1, hy: 'card', 'IHG One Rewards': 1, 'Marriott Bonvoy': 1, 'Wyndham Rewards': 1 },
  mr: { 'Aer Lingus AerClub': 1, 'Aeromexico Rewards': 1.6, 'Air Canada Aeroplan': 1, 'Air France-KLM Flying Blue': 1, 'ANA Mileage Club': 1,
    'Avianca LifeMiles': 1, 'British Airways Club (Avios)': 1, 'Cathay Pacific Asia Miles': 0.8, dl: 1, 'Emirates Skywards': 0.8,
    'Iberia Club (Avios)': 1, b6: 0.8, 'Qantas Frequent Flyer': 1, 'Qatar Privilege Club': 1, 'Singapore Airlines KrisFlyer': 1,
    'Virgin Atlantic Flying Club': 1, 'Choice Privileges': 1, 'Hilton Honors': 2, 'Marriott Bonvoy': 1 },
  ty: { 'Air France-KLM Flying Blue': 1, aa: 1, 'Avianca LifeMiles': 1, 'Cathay Pacific Asia Miles': 1, 'Copa ConnectMiles': 1,
    'Emirates Skywards': 0.8, 'Etihad Guest': 1, 'EVA Infinity MileageLands': 1, 'Japan Airlines Mileage Bank': 1, b6: 1,
    'Qantas Frequent Flyer': 1, 'Qatar Privilege Club': 1, 'Singapore Airlines KrisFlyer': 1, 'Thai Royal Orchid Plus': 1,
    'Turkish Miles&Smiles': 1, 'Virgin Atlantic Flying Club': 1, 'Accor Live Limitless': 0.5, 'Choice Privileges': 1.5, 'Wyndham Rewards': 1 },
  c1: { 'Aeromexico Rewards': 1, 'Air Canada Aeroplan': 1, 'Air France-KLM Flying Blue': 1, 'Avianca LifeMiles': 1,
    'British Airways Club (Avios)': 1, 'Cathay Pacific Asia Miles': 1, 'Copa ConnectMiles': 0.75, 'Emirates Skywards': 0.75,
    'Etihad Guest': 1, 'EVA Infinity MileageLands': 0.75, 'Finnair Plus': 1, 'Japan Airlines Mileage Bank': 0.75, b6: 0.6,
    'Qantas Frequent Flyer': 1, 'Qatar Privilege Club': 1, 'Singapore Airlines KrisFlyer': 1, 'TAP Miles&Go': 1,
    'Turkish Miles&Smiles': 1, 'Virgin Red': 1, 'Accor Live Limitless': 0.5, 'Choice Privileges': 1, 'Wyndham Rewards': 1 },
  bt: { 'Aer Lingus AerClub': 1, 'Air France-KLM Flying Blue': 1, 'Air Canada Aeroplan': 1, as: 1, 'Avianca LifeMiles': 1,
    'British Airways Club (Avios)': 1, 'Cathay Pacific Asia Miles': 1, 'Emirates Skywards': 1, 'Etihad Guest': 1, 'Iberia Club (Avios)': 1,
    'Japan Airlines Mileage Bank': 1, b6: 1, 'Qatar Privilege Club': 1, wn: 1, 'TAP Miles&Go': 1, 'Turkish Miles&Smiles': 1, ua: 1,
    'Virgin Red': 1, 'Accor Live Limitless': 0.67, hy: 1, 'IHG One Rewards': 1, 'Marriott Bonvoy': 1, 'Hilton Honors': 1, 'Wyndham Rewards': 1 },
  wf: { 'Aer Lingus AerClub': 1, 'Air France-KLM Flying Blue': 1, 'Avianca LifeMiles': 1, 'British Airways Club (Avios)': 1,
    'Cathay Pacific Asia Miles': 1, 'Iberia Club (Avios)': 1, b6: 1, 'Virgin Atlantic Flying Club': 1, 'Choice Privileges': 2, 'Wyndham Rewards': 2 },
};

// Programs that price awards off the cash fare (revenue based), where cash / cents-per-point is a fair estimate.
export const AWARD_EST = {
  wn: { cpp: 1.35, label: 'Southwest pts', close: true },
  b6: { cpp: 1.35, label: 'TrueBlue pts', close: true },
  ua: { cpp: 1.25, label: 'United miles' },
  dl: { cpp: 1.15, label: 'Delta miles' },
  aa: { cpp: 1.3, label: 'AA miles' },
  as: { cpp: 1.3, label: 'Atmos pts' },
};
export const AIRLINE_PROGRAM = { WN: 'wn', B6: 'b6', UA: 'ua', DL: 'dl', AA: 'aa', AS: 'as', HA: 'as', F9: 'f9' };

export function ratioLabel(r) {
  if (r === 1) return '1:1';
  if (r === 0.8) return '5:4';
  if (r === 0.75) return '4:3';
  if (r === 0.6) return '5:3';
  if (r === 0.5) return '2:1';
  if (r === 2) return '1:2';
  if (r === 1.5) return '1:1.5';
  if (r === 1.6) return '1:1.6';
  if (r === 0.67) return '3:2';
  return '1:' + r;
}
