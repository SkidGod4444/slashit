/** The first one whose words are in a group's name is its icon. */
const WORDS = {
  cake: "birthday|bday|cake",
  ring: "wedding|shaadi|marriage|engagement|sangeet",
  party: "party|new year|farewell|holi|diwali|fest",
  beach: "goa|beach|sea|island|pondi\\w*|andaman|maldives",
  mountain: "trek\\w*|hike|hills?|mountains?|manali|ladakh|leh|shimla|kasol|spiti|himachal|kashmir|rishikesh|lonavala|camp\\w*",
  home: "flat\\w*|room\\w*|home|house|hostel|pg|rent|apartment",
  college: "college|class|school|uni|university|batch|campus|hackathon",
  work: "office|work|team|startup|colleagues",
  cricket: "cricket|ipl",
  football: "football|turf|futsal|match",
  gym: "gym|fitness",
  film: "movies?|films?|netflix|ott|hotstar",
  music: "concerts?|music|gig|band",
  game: "gam(?:e|es|ing|ers)|bgmi|valorant|ps5",
  cup: "chai|coffee|cafe|tea",
  food: "food|lunch|dinner|breakfast|brunch|pizza|biryani|momos?|mess|canteen|snacks?|swiggy|zomato",
  cart: "grocer\\w*|shopping|kitchen|market",
  car: "car|cab|ride|petrol|fuel|drive|road|uber|ola",
  plane: "trips?|travel|tour|vacation|holidays?|flight",
  health: "doctor|medicines?|meds|pharmacy|chemist|hospital|clinic|dentist",
  people: "family|parents|cousins?|friends?|gang|squad|boys|girls|bros|crew",
};
/** The coin is for every other name. */
export type GroupIcon = keyof typeof WORDS | "coin";

const FINDERS = (Object.keys(WORDS) as (keyof typeof WORDS)[]).map((icon) => [icon, new RegExp(`(?:^|[^a-z])(?:${WORDS[icon]})(?![a-z])`)] as const);

/** The icon that fits a group's name, so that nobody has to pick one. */
export function groupIcon(name: string): GroupIcon {
  const plain = name.toLowerCase();
  return FINDERS.find(([, finder]) => finder.test(plain))?.[0] ?? "coin";
}
