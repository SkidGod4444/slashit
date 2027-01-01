import { fullName, sameName } from "./sent-to";
import { titleOf, toWhom } from "./title";

/**
 * What a payment was for, going by what someone typed, or else by the name of the shop. What kind of shop it is stands in its
 * QR code as a number, but only the payment app sees that one. No screenshot shows it.
 */
export type SpendingKind = "food" | "shopping" | "rides" | "trips" | "home" | "fun" | "health" | "study" | "other";
type Words = Partial<Record<Exclude<SpendingKind, "other">, string>>;

// Each entry is a word or a few that belong together. "Snack" also finds "snacks".

/** Clear wherever it stands. None of it can be a person's name, because most names here are of people. */
const CLEAR: Words = {
  food:
    "food, lunch, dinner, breakfast, brunch, supper, snack, meal, restaurant, resto, restro, cafe, cafeteria, canteen, mess, dhaba, eatery, bakery, tiffin, thali, buffet, fast food, street food, " +
    "pizza, burger, sandwich, pasta, noodle, chowmein, maggi, momo, biryani, pulao, fried rice, dosa, idli, vada, uttapam, paratha, roti, naan, samosa, kachori, pakora, chaat, pani puri, golgappa, pav bhaji, vada pav, poha, upma, " +
    "chole, rajma, chicken, mutton, kebab, tikka, shawarma, tandoori, barbeque, bbq, grill, soup, salad, curry, omelette, popcorn, fries, chips, kurkure, namkeen, biscuit, cookie, chocolate, cake, pastry, donut, " +
    "ice cream, icecream, kulfi, dessert, sweets, gulab jamun, rasgulla, jalebi, tea, chai, coffee, juice, shake, milkshake, smoothie, lassi, soda, coke, pepsi, sprite, thums up, red bull, cold drink, soft drink, energy drink, water bottle, bisleri, " +
    "swiggy, bundl, zomato, eternal limited, eternal ltd, eatsure, eatclub, rebel foods, faasos, behrouz, dominos, jubilant foodworks, mcdonalds, mc donalds, hardcastle restaurants, kfc, burger king, pizza hut, devyani international, sapphire foods, " +
    "subway, starbucks, dunkin, chaayos, chai point, haldiram, bikanervala, baskin robbins, theobroma, wow momo",
  shopping:
    "grocery, grocer, shopping, supermarket, hypermarket, kirana, provision, milk, vegetable, veggies, fruit, clothes, clothing, shirt, tshirt, t shirt, jeans, trouser, kurta, saree, jacket, hoodie, sweater, dress, socks, shoes, footwear, slippers, sandals, sneakers, " +
    "perfume, cosmetics, makeup, skincare, soap, shampoo, toothpaste, toothbrush, detergent, toiletries, sanitary pad, bedsheet, blanket, pillow, mattress, furniture, utensil, bucket, heater, bulb, " +
    "charger, earphone, headphone, earbuds, power bank, pendrive, phone cover, mobile cover, screen guard, tempered glass, electronics, gift, flowers, bouquet, florist, jewellery, jewellers, garments, textiles, boutique, " +
    "amazon, flipkart, myntra, ajio, meesho, fashnear, nykaa, fsn e commerce, blinkit, blink commerce, grofers, zepto, kiranakart, instamart, swiggy instamart, bigbasket, big basket, innovative retail, dmart, d mart, avenue supermarts, jiomart, " +
    "reliance retail, reliance fresh, reliance smart, decathlon, ikea, croma, zudio, westside, pantaloons, lenskart, firstcry, miniso",
  rides:
    "cab, car, ride, taxi, rickshaw, auto rickshaw, metro, bus, petrol, diesel, fuel, cng, parking, toll, fastag, puncture, bike, scooty, scooter, mechanic, car rent, bike rent, car rental, bike rental, scooty rent, car wash, ev charging, " +
    "uber, ola, ani technologies, rapido, roppen, namma yatri, indrive, blusmart, yulu, zoomcar, metro rail, dmrc, bmtc, ksrtc, msrtc, filling station, service station, petroleum, indian oil, iocl, bpcl, hpcl, hp petrol",
  trips:
    "trip, travel, tour, tourism, resort, homestay, guest house, vacation, holiday, flight, train, railway, trek, trekking, camping, airport, luggage, visa fee, passport, " +
    "irctc, airbnb, oyo, zostel, makemytrip, goibibo, ixigo, cleartrip, easemytrip, agoda, redbus, abhibus, indigo, interglobe aviation, air india, akasa, spicejet",
  home:
    "rent, hostel fee, maid, electricity, light bill, power bill, current bill, water bill, gas bill, phone bill, mobile bill, wifi, wi fi, internet, broadband, landline, gas cylinder, cylinder, lpg, plumber, electrician, carpenter, laundry, dry clean, dry cleaners, " +
    "jio, airtel, bsnl, vodafone, act fibernet, dth, tata play, tata power, adani electricity, bescom, bses, indane, bharat gas, hp gas, nobroker, urban company",
  fun:
    "movie, film, cinema, theatre, netflix, hotstar, jiohotstar, spotify, prime video, youtube premium, concert, gaming, cricket, football, badminton, volleyball, turf, bowling, snooker, billiards, pool table, karaoke, arcade, amusement park, water park, theme park, museum, zoo, " +
    "pub, nightclub, beer, wine, whisky, whiskey, vodka, alcohol, liquor, hookah, house party, balloons, decorations, fireworks, gym, swimming, pvr, inox, cinepolis, bookmyshow, bigtree entertainment, wonderla",
  health:
    "medicine, meds, medical, medico, doctor, pharmacy, pharma, chemist, druggist, hospital, clinic, nursing home, dentist, dental, blood test, lab test, x ray, mri, physiotherapy, vaccine, injection, bandage, first aid, diagnostics, pathology, pathlabs, healthcare, " +
    "optician, opticals, spectacles, haircut, hair cut, salon, saloon, barber, beauty parlour, spa, massage, 1mg, pharmeasy, netmeds, medplus, practo",
  study:
    "stationery, stationers, notebook, textbook, xerox, photocopy, printout, print out, printing, tuition, coaching, exam fee, exam form, college fee, school fee, course fee, semester fee, library fine, book depot, book store, book shop, udemy, coursera, unacademy, physicswallah",
};

/** Clear when someone typed it. In a name it may be the person, such as Priya Puri or Paneer Selvam. */
const TYPED: Words = {
  food: "puri, poori, paneer, laddu, dal, rice, egg, fish, bread, butter, cheese, curd, ghee, roll, wrap, pav, sweet, drinking water",
  shopping: "mango, banana, apple, onion, potato, tomato, bag, belt, kitchen",
  rides: "auto",
  trips: "hotel, hotel room",
  fun: "match, game, chess, tennis, show, park, rum, playstation, ps5",
  health: "tablet, eye drops, facial, check up, checkup",
  study: "pen, pencil, print, exam, course, assignment",
};

/** Clear on the sign of a shop. Someone who types it may mean something else. */
const SIGNS: Words = {
  food: "kitchen, foods, bakers, caterers, catering, udupi, halwai, chinese, pizzeria, creamery, diner",
  shopping: "super mart, supermart, general store, fashion, electricals, mobiles, hardware, emporium, toys",
  rides: "fuels, motors, automobiles, tyres",
  trips: "lodge",
  fun: "entertainment",
  health: "beauty",
  study: "book, academy, institute, university, college, school",
};

/** Counts only when nothing clearer is there: "Birthday" is fun, and "Birthday cake" is food. */
const VAGUE: Words = {
  shopping: "store, mart, market, mall, bazaar, bazar, shop",
  trips: "ticket, stay, goa, manali, booking",
  home: "flat, room, home, house, hostel, pg, recharge, water, gas, bills, maintenance, deposit, cleaning, subscription",
  fun: "party, birthday, bday, anniversary, new year, diwali, holi, club, bar, drink, entry, pool, prime",
  study: "fee, book, class, school, college",
};
const VAGUE_SIGNS: Words = { food: "bhavan, bhawan", shopping: "store, mart, market, bazaar, bazar, shop", trips: "hotel, residency" };

type Kinds = Map<string, SpendingKind>;
const listOf = (...lists: Words[]): Kinds => new Map(lists.flatMap((words) => Object.entries(words).flatMap(([kind, list]) => list.split(", ").map((word) => [word, kind as SpendingKind] as const))));
const NOTE = { clear: listOf(CLEAR, TYPED), vague: listOf(VAGUE) };
const SHOP = { clear: listOf(CLEAR, SIGNS), vague: listOf(VAGUE_SIGNS) };
/** The most words of one entry. */
const MOST = 3;

/** Some names of shops run into the next word: "ZOMATOLTD". The longer one comes first. */
const BRANDS: [string, SpendingKind][] = [["swiggyinstamart", "shopping"], ["swiggy", "food"], ["zomato", "food"], ["dominos", "food"], ["blinkit", "shopping"], ["bigbasket", "shopping"], ["flipkart", "shopping"], ["rapido", "rides"], ["makemytrip", "trips"], ["bookmyshow", "fun"]];

/** What comes after these says when, where or with whom. So "Petrol for the trip" is petrol. */
const NEXT = new Set(["for", "at", "in", "to", "from", "with", "on", "of", "by", "near", "after", "before", "and", "n"]);

/** "Dinner & a movie" is [["dinner"], ["a", "movie"]]. */
function partsOf(text: string): string[][] {
  const words = text.normalize("NFKD").replace(/[\p{M}'’`]/gu, "").toLowerCase().replace(/[&+,/;|]/g, " and ").match(/\b(?:1mg|ps5)\b|[a-z]+/g);
  const parts: string[][] = [[]];
  for (const word of words ?? []) {
    if (NEXT.has(word)) parts.push([]);
    else parts.at(-1)!.push(word);
  }
  return parts;
}

/** As it is, or more than one of it: "snacks", "sandwiches", "groceries". */
const look = (list: Kinds, word: string) => list.get(word) ?? (word.length < 4 ? undefined : (list.get(word.replace(/s$/, "")) ?? list.get(word.replace(/es$/, "")) ?? list.get(word.replace(/ies$/, "y"))));

/** The last one that is known, because that is what "Birthday cake" is. Words that belong together go first, as in "House party". */
function lastIn(part: string[], list: Kinds): SpendingKind | undefined {
  for (let end = part.length; end > 0; end--)
    for (let count = Math.min(MOST, end); count > 0; count--) {
      const kind = look(list, part.slice(end - count, end).join(" "));
      if (kind) return kind;
    }
  return undefined;
}

/** Long enough that one wrong letter seldom makes it another word. The first letter is nearly always right. */
const LONG = Map.groupBy([...NOTE.clear].filter(([word]) => /^[a-z]{6,}$/.test(word)), ([word]) => word[0]!);
/** Words of their own that are one letter away from one of those. */
const REAL = new Set(["better", "bitter", "branch", "bunch", "fight", "message", "stopping"]);
const VOWELS = /^[aeiou]{2}$/;

/** One letter is too many or missing, one vowel is another, or two letters have changed places. Other letters make another word too often: "report" is no resort. */
function nearly(a: string, b: string): boolean {
  if (a.length > b.length) return nearly(b, a);
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  const [restA, restB] = [a.slice(same), b.slice(same)];
  if (a.length < b.length) return restA === restB.slice(1);
  return (restA.slice(1) === restB.slice(1) && VOWELS.test(restA[0]! + restB[0]!)) || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2));
}
const misspelled = (word: string) => (word.length < 5 || REAL.has(word) ? undefined : LONG.get(word[0]!)?.find(([known]) => nearly(word, known))?.[1]);
const brandOf = (word: string) => BRANDS.find(([brand]) => word.startsWith(brand))?.[1];

/** The kind of a payment by its title: a note, or "Payment to" and a name. It is "other" when no word is known, and never a guess. */
export function kindOf(title: string): SpendingKind {
  const shop = toWhom(title);
  const parts = partsOf(shop ?? title);
  const { clear, vague } = shop === null ? NOTE : SHOP;
  const ways: ((part: string[]) => SpendingKind | undefined)[] = [
    (part) => lastIn(part, clear),
    (part) => part.map(brandOf).find(Boolean),
    // A name that is nearly a word is still a name.
    (part) => (shop === null ? part.map(misspelled).findLast(Boolean) : undefined),
    (part) => lastIn(part, vague),
  ];
  for (const way of ways)
    for (const part of parts) {
      const kind = way(part);
      if (kind) return kind;
    }
  return "other";
}

/** What the server knows of a payment, and the lists in the app do not show. */
export type Said = { note: string | null; payee: string | null };

/**
 * The kind of each of these payments. The note goes first, and the shop's name helps out when the note says nothing. A small
 * shop often has the name of its owner, so what was typed for one payment to them also counts for the others, as long as it was
 * always the same kind. Not for `friends`: money that went to one of them can be for anything.
 */
export function kindsOf(list: Said[], friends: string[]): SpendingKind[] {
  const known = new Map<string, Set<SpendingKind>>();
  const rows = list.map(({ note, payee }) => {
    const typed = note ? kindOf(note) : "other";
    const owner = payee && !friends.some((name) => sameName(name, payee)) ? fullName(payee) : null;
    if (owner && typed !== "other") known.set(owner, (known.get(owner) ?? new Set()).add(typed));
    return { owner, kind: typed === "other" && payee ? kindOf(titleOf({ note: null, payee, given: false })) : typed };
  });
  return rows.map(({ owner, kind }) => {
    const before = owner && known.get(owner);
    return kind === "other" && before && before.size === 1 ? [...before][0]! : kind;
  });
}

/** What the server says, if this app knows it, or else what the title says. */
export const kindFor = ({ title, spentOn }: { title: string; spentOn?: SpendingKind }): SpendingKind => (spentOn && spentOn !== "other" && spentOn in CLEAR ? spentOn : kindOf(title));
