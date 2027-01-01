import { expect, test } from "bun:test";
import { kindFor, kindOf, kindsOf, type SpendingKind } from "./kind";
import { titleOf } from "./title";

const notes = (kind: SpendingKind, ...titles: string[]) => expect(titles.map((title) => [title, kindOf(title)])).toEqual(titles.map((title) => [title, kind]));
/** As the app shows a payment without a note: "Payment to Sharma Medicos". */
const shops = (kind: SpendingKind, ...names: string[]) =>
  expect(names.map((payee) => [payee, kindOf(titleOf({ note: null, payee, given: false }))])).toEqual(names.map((payee) => [payee, kind]));

test("what someone typed tells the kind", () => {
  notes("food", "Soda & Chips", "2 samosa", "Cold drinks", "Maggi and egg", "Chicken roll", "Masala dosa", "Milkshake", "biscuits", "Dinner at Goa", "Mc Donald's", "Domino’s", "Tea/coffee");
  notes("shopping", "Groceries", "T-shirt", "Phone cover", "Shampoo", "Vegetables", "Gift for Meera", "Milk", "Charger");
  notes("rides", "Auto to college", "Airport cab", "Bike rent", "Petrol for Goa trip", "Metro card recharge", "Parking");
  notes("trips", "Goa trip", "Hotel room", "Train tickets", "Flight to Pune", "Trekking");
  notes("home", "Room rent", "Light bill", "Wi-Fi", "Gas cylinder", "Maid", "Laundry", "Recharge", "Bills");
  notes("fun", "Movie tickets", "Turf booking", "House party", "Bowling", "Beer", "Birthday", "PVR");
  notes("health", "Hospital bill", "Medical store", "Blood test", "Haircut", "Tablets");
  notes("study", "Print outs", "Exam fees", "Xerox", "Notebooks", "College fees");
});

test("a word that says more goes before one that says little, wherever it stands", () => {
  notes("food", "Party snacks", "Room dinner", "Birthday cake", "Hotel food", "Train snacks", "Pizza party");
  notes("fun", "Match tickets", "Concert tickets");
  notes("rides", "Cab home");
  notes("health", "Doctor bill");
  notes("shopping", "Birthday gift", "Gym shoes");
});

test("the first of two things is the kind, and not what it was for", () => {
  notes("food", "Dinner and movie", "Lunch for the trip", "Snacks for train");
  notes("fun", "Movie, dinner", "Movie with snacks");
  notes("rides", "Uber for dinner");
});

test("a slip of the finger is still understood, but only in longer words", () => {
  notes("food", "Diner", "Swigy", "Resturant", "Biriyani", "Coffe", "Brekfast");
  notes("rides", "Petorl");
  notes("health", "Medicne");
  notes("shopping", "Grocary");
  notes("other", "Steam", "Cabinet", "Parent", "Winner", "Fight", "Message", "Report", "Branch", "Painting", "Convert", "abc", "Test", "Dinesh", "Marta");
});

test("the name of a shop tells the kind", () => {
  shops("food", "SHARMA DHABA", "New Delhi Restaurant", "Gupta Sweets And Bakers", "Kaveri Tiffin Centre", "Rahul Fast Food", "Mom's Kitchen", "Shree Udupi Bhavan", "JUICE JUNCTION", "ZOMATOLTD", "Pizza Hotel", "Hotel Sagar Restaurant", "House of Biryani");
  shops("shopping", "Verma General Store", "GUPTA KIRANA STORE", "City Super Mart", "Anand Garments", "Modern Electronics", "Metro Shoes", "Fresh Vegetables");
  shops("rides", "Asha Filling Station", "INDIAN OIL CORPORATION", "Ravi Petroleum", "Delhi Metro Rail Corporation");
  shops("trips", "Priya Tours and Travels", "Sunrise Resort");
  shops("home", "Airtel Store", "Bharat Gas Agency");
  shops("fun", "Galaxy Cinemas", "Strike Bowling");
  shops("health", "Arjun Medical & General Store", "Meera Medicos", "City Diagnostics", "Style Salon");
  shops("study", "Campus Xerox", "Rahul Stationers", "Modern Book Depot");
});

test("a company that is known by another name is that other one", () => {
  shops("food", "Bundl Technologies Pvt Ltd", "ETERNAL LIMITED", "Jubilant FoodWorks");
  shops("shopping", "Blink Commerce Private Limited", "KIRANAKART TECHNOLOGIES", "Innovative Retail Concepts", "Avenue Supermarts Ltd", "Swiggy Instamart");
  shops("rides", "Roppen Transportation Services", "ANI Technologies", "Uber India Systems");
  shops("fun", "Bigtree Entertainment");
});

test("a person's name is never a kind, also when it looks like a word", () => {
  shops("other", "Suresh Babu", "MR RAVI KUMAR", "Payal Barua", "Test Person", "Priya Puri", "Arjun Mall", "Kiran Dal", "Meera Park", "Dinesh Rawat", "Mango Devi", "Marta Singh", "Asha Traders");
  notes("other", "Payment", "Money given", "", "   ", "😀", "123");
});

test("it is the same however it is written", () => {
  notes("food", "DINNER", "dinner!!", "  Dinner  ", "Dinner😋", "3x chai", "chai(2)", "Café");
});

test("a long list is sorted at once", () => {
  const titles = Array.from({ length: 5000 }, (_, i) => `Something unclear ${"qwertyuiop"[i % 10]}${i} dinnr`);
  const start = performance.now();
  for (const title of titles) kindOf(title);
  expect(performance.now() - start).toBeLessThan(500);
});

test("the shop's name helps out when the note says nothing", () => {
  const kinds = kindsOf([{ note: "With Meera", payee: "SHARMA DHABA" }, { note: "Petrol", payee: "Sharma Dhaba" }, { note: null, payee: "City Diagnostics" }, { note: "abc", payee: "Dinesh Rawat" }, { note: null, payee: null }], []);
  expect(kinds).toEqual(["food", "rides", "health", "other", "other"]);
});

test("what was typed once for a shopkeeper counts for the other payments to them", () => {
  const paid = (note: string | null, payee: string) => ({ note, payee });
  // The bank writes the name in its own way, and a phone reads an l for an I.
  expect(kindsOf([paid(null, "MR DlNESH RAWAT"), paid("Chai", "Dinesh Rawat"), paid("with everyone", "Dinesh Rawat"), paid(null, "Dinesh Kumar")], [])).toEqual(["food", "food", "food", "other"]);
  // Not always the same, so nobody knows.
  expect(kindsOf([paid("Chai", "Dinesh Rawat"), paid("Cab", "Dinesh Rawat"), paid(null, "Dinesh Rawat")], [])).toEqual(["food", "rides", "other"]);
  // Too many people have that first name.
  expect(kindsOf([paid("Chai", "Dinesh"), paid(null, "Dinesh")], [])).toEqual(["food", "other"]);
});

test("nothing is learned from money that went to a friend", () => {
  const list = [{ note: "Dinner", payee: "Meera Nair" }, { note: null, payee: "MEERA NAIR" }];
  expect(kindsOf(list, ["Asha", "Meera"])).toEqual(["food", "other"]);
  expect(kindsOf(list, ["Asha"])).toEqual(["food", "food"]);
});

test("the app takes what the server says, unless it does not know that kind or was told nothing", () => {
  expect(kindFor({ title: "abc", spentOn: "health" })).toBe("health");
  expect(kindFor({ title: "Dinner" })).toBe("food");
  expect(kindFor({ title: "Dinner", spentOn: "pets" as SpendingKind })).toBe("food");
});
