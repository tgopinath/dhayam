/**
 * Clubs (hang-out rooms): pure helpers shared by the app, the rules tests and the e2e test.
 * Every limit here is mirrored in the THAAYAM CLUBS block of firestore.rules — the rules are what
 * enforce it; these copies only give the user a friendly message before a write is refused.
 */

export const CLUB_MAX_MEMBERS = 50;
export const CLUB_MAX_JOINED = 10; // clubs one person can be in (client-side cap)
export const REACT_GAP_MS = 3000; // one reaction every 3 s per member (rules: lastReactAt + 3 s)
export const PRESENCE_BEAT_MS = 25_000;
export const PRESENCE_ONLINE_MS = 70_000;
export const TABLE_STALE_MS = 3 * 60 * 60_000;
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export type ClubRole = 'owner' | 'admin' | 'member';
export type JoinMode = 'open' | 'approval';

/** Week number, Monday 00:00 UTC based (1 Jan 1970 was a Thursday, so shift by 3 days). Same formula as the rules. */
export const clubWeek = (ms: number) => Math.floor((ms + 259_200_000) / 604_800_000);
export const weekStartMs = (week: number) => week * 604_800_000 - 259_200_000;

// ───────────────────────── names ─────────────────────────

/** Letters (Latin + Tamil block), digits and single spaces; 3–24 characters; starts and ends with a letter/digit. */
export const NAME_RE = /^[A-Za-z0-9஀-௿][A-Za-z0-9஀-௿ ]{1,22}[A-Za-z0-9஀-௿]$/;

/**
 * Block list, matched as substrings of the lower-cased name. English and transliterated Tamil abuse, Tamil-script
 * abuse, and words that impersonate the game's staff. The same list is in firestore.rules (dcBlocked).
 */
export const BLOCKED = [
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'whore', 'slut', 'nigg', 'rape', 'porn', 'sex', 'nazi', 'hitler',
  'otha', 'punda', 'pundai', 'sunni', 'thevdiya', 'thevidiya', 'koothi', 'oombu', 'baadu',
  'ஓத்த', 'புண்ட', 'சுன்னி', 'தேவடியா', 'கூதி', 'ஓம்பு',
  'admin', 'official', 'moderator', 'thaayamteam', 'dhayamteam',
];

export type NameProblem = 'length' | 'chars' | 'spaces' | 'blocked' | null;

export function nameProblem(raw: string): NameProblem {
  const n = raw;
  if (n.length < 3 || n.length > 24) return 'length';
  if (!NAME_RE.test(n)) return 'chars';
  if (n.includes('  ')) return 'spaces';
  const flat = n.toLowerCase().replace(/ /g, '');
  if (BLOCKED.some((w) => flat.includes(w))) return 'blocked';
  return null;
}

/** Name key used for the uniqueness doc: lower-case, as typed (single spaces are already enforced). */
export const nameKey = (n: string) => n.toLowerCase();

/** Generated club names, each in English and Tamil. Picked pairs are always valid. */
const PLACES: [string, string][] = [
  ['Madurai', 'மதுரை'], ['Kovai', 'கோவை'], ['Thanjai', 'தஞ்சை'], ['Nellai', 'நெல்லை'], ['Chennai', 'சென்னை'], ['Trichy', 'திருச்சி'],
  ['Kaveri', 'காவிரி'], ['Vaigai', 'வைகை'], ['Marina', 'மெரினா'], ['Kumari', 'குமரி'], ['Salem', 'சேலம்'], ['Erode', 'ஈரோடு'],
];
const THINGS: [string, string][] = [
  ['Tigers', 'புலிகள்'], ['Peacocks', 'மயில்கள்'], ['Elephants', 'யானைகள்'], ['Lions', 'சிங்கங்கள்'], ['Kites', 'பருந்துகள்'],
  ['Dice Kings', 'தாய ராஜாக்கள்'], ['Champions', 'வீரர்கள்'], ['Friends', 'நண்பர்கள்'], ['Stars', 'நட்சத்திரங்கள்'], ['Lamps', 'விளக்குகள்'],
];
export function generateNames(count: number, lang: Lang, rand = Math.random): string[] {
  const out = new Set<string>();
  let guard = 0;
  while (out.size < count && guard++ < 200) {
    const p = PLACES[Math.floor(rand() * PLACES.length)], t = THINGS[Math.floor(rand() * THINGS.length)];
    const n = lang === 'ta' ? `${p[1]} ${t[1]}` : `${p[0]} ${t[0]}`;
    if (!nameProblem(n)) out.add(n);
  }
  return [...out];
}

export const EMBLEMS = ['🦚', '🐅', '🐘', '🪷', '🪔', '🌾', '🥥', '🎲', '👑', '⭐', '🌺', '🐓'];

// ───────────────────────── reactions ─────────────────────────

/** Fixed reactions: no free text in clubs. Keys are stored; the rules allow only these keys. */
export const REACTIONS: { key: string; emoji?: string; en: string; ta: string }[] = [
  { key: 'e_wave', emoji: '👋', en: 'Wave', ta: 'கை அசைப்பு' },
  { key: 'e_vanakkam', emoji: '🙏', en: 'Vanakkam', ta: 'வணக்கம்' },
  { key: 'e_party', emoji: '🎉', en: 'Celebrate', ta: 'கொண்டாட்டம்' },
  { key: 'e_clap', emoji: '👏', en: 'Clap', ta: 'கைதட்டு' },
  { key: 'e_fire', emoji: '🔥', en: 'Fire', ta: 'தீ' },
  { key: 'e_heart', emoji: '❤️', en: 'Love', ta: 'அன்பு' },
  { key: 'e_dice', emoji: '🎲', en: 'Dice', ta: 'தாயம்' },
  { key: 'e_trophy', emoji: '🏆', en: 'Trophy', ta: 'கோப்பை' },
  { key: 'p_play', en: "Let's play!", ta: 'விளையாடலாமா?' },
  { key: 'p_join', en: 'Join my table', ta: 'என் மேசைக்கு வாங்க' },
  { key: 'p_gg', en: 'Good game!', ta: 'நல்ல ஆட்டம்!' },
  { key: 'p_thanks', en: 'Thank you!', ta: 'நன்றி!' },
  { key: 'p_brb', en: 'Back in 5 min', ta: '5 நிமிடத்தில் வருகிறேன்' },
  { key: 'p_one', en: 'One more game?', ta: 'இன்னொரு ஆட்டம்?' },
  { key: 'p_luck', en: 'Good luck!', ta: 'வாழ்த்துக்கள்!' },
  { key: 'p_night', en: 'Good night', ta: 'இனிய இரவு' },
];
export const REACTION_KEYS = REACTIONS.map((r) => r.key);

// ───────────────────────── language ─────────────────────────

export type Lang = 'en' | 'ta';

export const STR = {
  clubs: { en: 'Clubs', ta: 'கிளப்புகள்' },
  myClubs: { en: 'My clubs', ta: 'என் கிளப்புகள்' },
  noClubs: { en: 'You are not in a club yet. Create one or join with a code.', ta: 'நீங்கள் இன்னும் எந்தக் கிளப்பிலும் இல்லை. புதிதாக உருவாக்குங்கள் அல்லது குறியீட்டுடன் சேருங்கள்.' },
  create: { en: 'Create club', ta: 'கிளப் உருவாக்கு' },
  join: { en: 'Join', ta: 'சேர்' },
  joinCode: { en: 'Join with code', ta: 'குறியீட்டுடன் சேர்' },
  code: { en: 'Club code', ta: 'கிளப் குறியீடு' },
  request: { en: 'Ask to join', ta: 'சேர கோரிக்கை' },
  requested: { en: 'Request sent', ta: 'கோரிக்கை அனுப்பப்பட்டது' },
  open: { en: 'Open', ta: 'திறந்தது' },
  approval: { en: 'Approval', ta: 'ஒப்புதல்' },
  openClubs: { en: 'Open clubs', ta: 'திறந்த கிளப்புகள்' },
  ranking: { en: 'Club ranking · this week', ta: 'கிளப் தரவரிசை · இந்த வாரம்' },
  rankingNote: { en: 'Points = finished club games this week', ta: 'புள்ளிகள் = இந்த வாரம் முடிந்த கிளப் ஆட்டங்கள்' },
  name: { en: 'Club name', ta: 'கிளப் பெயர்' },
  suggest: { en: 'Pick a name', ta: 'ஒரு பெயரைத் தேர்ந்தெடு' },
  more: { en: 'More names', ta: 'மேலும் பெயர்கள்' },
  emblem: { en: 'Emblem', ta: 'சின்னம்' },
  whoJoins: { en: 'Who can join', ta: 'யார் சேரலாம்' },
  anyone: { en: 'Anyone', ta: 'யார் வேண்டுமானாலும்' },
  approve: { en: 'Approve', ta: 'ஏற்றுக்கொள்' },
  decline: { en: 'Decline', ta: 'நிராகரி' },
  members: { en: 'Members', ta: 'உறுப்பினர்கள்' },
  hangout: { en: 'Hang-out', ta: 'சந்திப்பு' },
  tables: { en: 'Tables', ta: 'மேசைகள்' },
  board: { en: 'Leaderboard', ta: 'தரவரிசை' },
  onlineNow: { en: 'Online now', ta: 'இப்போது ஆன்லைனில்' },
  nobodyOnline: { en: 'Only you are here right now.', ta: 'இப்போது நீங்கள் மட்டும் இருக்கிறீர்கள்.' },
  playing: { en: 'playing', ta: 'ஆடுகிறார்' },
  inLobby: { en: 'in the club', ta: 'கிளப்பில்' },
  reactions: { en: 'Reactions', ta: 'எதிர்வினைகள்' },
  noReactions: { en: 'No reactions yet — say Vanakkam!', ta: 'இன்னும் எதுவும் இல்லை — வணக்கம் சொல்லுங்கள்!' },
  slowDown: { en: 'Wait a moment before the next reaction', ta: 'அடுத்ததற்கு சற்று காத்திருங்கள்' },
  startTable: { en: 'Start a club table', ta: 'கிளப் மேசை தொடங்கு' },
  seats: { en: 'Seats', ta: 'இருக்கைகள்' },
  people: { en: 'People', ta: 'நபர்கள்' },
  bots: { en: 'Fill the rest with bots', ta: 'மீதியை போட்களால் நிரப்பு' },
  openTables: { en: 'Open tables', ta: 'திறந்த மேசைகள்' },
  noTables: { en: 'No open tables. Start one!', ta: 'திறந்த மேசைகள் இல்லை. ஒன்றைத் தொடங்குங்கள்!' },
  inPlay: { en: 'In play', ta: 'ஆட்டத்தில்' },
  history: { en: 'Table history', ta: 'மேசை வரலாறு' },
  noHistory: { en: 'No finished club games yet.', ta: 'இன்னும் முடிந்த கிளப் ஆட்டங்கள் இல்லை.' },
  won: { en: 'won', ta: 'வென்றார்' },
  draw: { en: 'No human winner', ta: 'மனித வெற்றியாளர் இல்லை' },
  week: { en: 'This week', ta: 'இந்த வாரம்' },
  allTime: { en: 'All time', ta: 'எல்லா நேரமும்' },
  wins: { en: 'wins', ta: 'வெற்றிகள்' },
  games: { en: 'games', ta: 'ஆட்டங்கள்' },
  noWins: { en: 'No wins yet. Finish a club table to get on the board.', ta: 'இன்னும் வெற்றிகள் இல்லை. கிளப் மேசையில் ஆடி வெல்லுங்கள்.' },
  owner: { en: 'owner', ta: 'உரிமையாளர்' },
  admin: { en: 'admin', ta: 'நிர்வாகி' },
  member: { en: 'member', ta: 'உறுப்பினர்' },
  you: { en: 'you', ta: 'நீங்கள்' },
  kick: { en: 'Remove', ta: 'நீக்கு' },
  makeAdmin: { en: 'Make admin', ta: 'நிர்வாகி ஆக்கு' },
  removeAdmin: { en: 'Remove admin', ta: 'நிர்வாகி நீக்கு' },
  leave: { en: 'Leave club', ta: 'கிளப்பை விட்டு வெளியேறு' },
  deleteClub: { en: 'Close club', ta: 'கிளப்பை மூடு' },
  ownerLeave: { en: 'The owner can close the club once everyone else has left.', ta: 'மற்ற அனைவரும் வெளியேறிய பின் உரிமையாளர் கிளப்பை மூடலாம்.' },
  requests: { en: 'Join requests', ta: 'சேர கோரிக்கைகள்' },
  invite: { en: 'Invite code', ta: 'அழைப்புக் குறியீடு' },
  copy: { en: 'Copy', ta: 'நகலெடு' },
  copied: { en: 'Copied', ta: 'நகலெடுக்கப்பட்டது' },
  full: { en: 'This club is full (50 members)', ta: 'இந்தக் கிளப் நிரம்பிவிட்டது (50 உறுப்பினர்கள்)' },
  signIn: { en: 'Sign in to use clubs.', ta: 'கிளப்புகளைப் பயன்படுத்த உள்நுழையவும்.' },
  offline: { en: 'Clubs need the online service, which is not set up in this build.', ta: 'கிளப்புகளுக்கு ஆன்லைன் சேவை தேவை; இந்தப் பதிப்பில் அது இல்லை.' },
  badLength: { en: 'Use 3 to 24 characters', ta: '3 முதல் 24 எழுத்துகள் பயன்படுத்தவும்' },
  badChars: { en: 'Letters, numbers and single spaces only', ta: 'எழுத்துகள், எண்கள், ஒற்றை இடைவெளி மட்டும்' },
  badSpaces: { en: 'Only single spaces', ta: 'ஒற்றை இடைவெளி மட்டும்' },
  badBlocked: { en: 'Please choose a friendlier name', ta: 'தயவுசெய்து நல்ல பெயரைத் தேர்ந்தெடுக்கவும்' },
  nameTaken: { en: 'That name is taken', ta: 'அந்தப் பெயர் ஏற்கனவே உள்ளது' },
  ownsOne: { en: 'You already own a club', ta: 'உங்களுக்கு ஏற்கனவே ஒரு கிளப் உள்ளது' },
  tooMany: { en: 'You are in 10 clubs already', ta: 'நீங்கள் ஏற்கனவே 10 கிளப்புகளில் உள்ளீர்கள்' },
  badCode: { en: 'No club with that code', ta: 'அந்தக் குறியீட்டில் கிளப் இல்லை' },
  banned: { en: 'You were removed from this club', ta: 'நீங்கள் இந்தக் கிளப்பிலிருந்து நீக்கப்பட்டீர்கள்' },
  failed: { en: 'That did not work. Try again.', ta: 'அது வேலை செய்யவில்லை. மீண்டும் முயலுங்கள்.' },
  clubTable: { en: 'Club table', ta: 'கிளப் மேசை' },
  search: { en: 'Search clubs', ta: 'கிளப்புகளைத் தேடு' },
  membersCount: { en: 'members', ta: 'உறுப்பினர்கள்' },
  points: { en: 'pts', ta: 'புள்ளி' },
  rules: { en: 'Clubs use fixed reactions only — no free chat. Club wins count only for games the server finished.', ta: 'கிளப்புகளில் நிலையான எதிர்வினைகள் மட்டும் — தனி அரட்டை இல்லை. சர்வர் முடித்த ஆட்டங்களுக்கு மட்டுமே வெற்றி கணக்கு.' },
} as const;

export type StrKey = keyof typeof STR;
export const tr = (lang: Lang, k: StrKey) => STR[k][lang];

export function randomCode(rand = Math.random) {
  let c = '';
  for (let i = 0; i < 6; i++) c += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return c;
}

export interface ClubGameRecord {
  gameId: string;
  winner: string | null;
  players: { id: string; name: string; kind: string }[];
  playerIds: string[];
  completedAt: number;
  week: number;
}

/** Leaderboard from finished club game records: wins first, then games played. */
export function boardFromGames(games: ClubGameRecord[], memberIds?: Set<string>) {
  const rows = new Map<string, { id: string; name: string; wins: number; games: number }>();
  for (const g of games) {
    for (const p of g.players) {
      if (!g.playerIds.includes(p.id)) continue; // bots
      if (memberIds && !memberIds.has(p.id)) continue;
      const r = rows.get(p.id) ?? { id: p.id, name: p.name, wins: 0, games: 0 };
      r.games += 1;
      if (g.winner === p.id) r.wins += 1;
      r.name = p.name;
      rows.set(p.id, r);
    }
  }
  return [...rows.values()].sort((a, b) => b.wins - a.wins || b.games - a.games || a.name.localeCompare(b.name));
}

/** Weekly ranking across clubs: only clubs whose counter is for this week count. */
export function rankClubs<T extends { week?: { key: number; games: number } }>(clubs: T[], week: number) {
  return clubs.filter((c) => c.week?.key === week && c.week.games > 0).sort((a, b) => b.week!.games - a.week!.games);
}
