import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { MAX_PICTURE_BYTES } from "@slashit/core";
import { createApp } from "../src/http";
import { addFriend, payment, setup, type Client } from "./helpers";

const t = await setup();
let asha: Client, rahul: Client;
beforeEach(async () => {
  await t.reset();
  [asha, rahul] = await Promise.all([t.signUp("+919876543210", "Asha"), t.signUp("+919876543211", "Rahul K")]);
});
afterAll(() => t.close());

/** One pixel, drawn as large as asked. */
const PIXEL = Uint8Array.fromBase64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");
const draw = (width: number, height: number) => new Bun.Image(PIXEL).resize(width, height);
const small = await draw(40, 60).png().bytes();
const kept = () => [...t.storage.kept.keys()];
const nameIn = (link: string | null) => link && /^https:\/\/files\.test\/(.+)\?signed$/.exec(link)![1]!;

/** A photo as a camera saves it: lying on its side, with a note to turn it and the place where it was taken. */
async function cameraPhoto(width: number, height: number) {
  const jpeg = await draw(width, height).jpeg().bytes();
  const text = (words: string) => [...words].map((letter) => letter.charCodeAt(0));
  const turned = [0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0];
  const exif = [...text("Exif\0\0MM"), 0, 42, 0, 0, 0, 8, 0, 1, ...turned, 0, 0, 0, 0, ...text("GPS 28.3670 N")];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif, ...jpeg.subarray(2)]);
}

describe("profile pictures", () => {
  test("a new one takes the place of the old one, and can be taken away", async () => {
    expect(asha.me.photo).toBeNull();
    const { status, body } = await asha.call("PUT", "/me/photo", small);
    expect(status).toBe(200);
    expect(body).toEqual({ ...asha.me, photo: expect.stringMatching(/^https:\/\/files\.test\/pfp\/[\da-f-]{36}\.webp\?signed$/) });
    expect(kept()).toEqual([nameIn(body.photo)!]);
    expect((await asha.call("GET", "/me")).body).toEqual(body);
    // Changing the name leaves it alone.
    expect((await asha.call("PATCH", "/me", { name: "Asha S", phone: asha.me.phone, upiId: "asha@bank" })).body.photo).toBe(body.photo);

    const { body: next } = await asha.call("PUT", "/me/photo", small);
    expect(next.photo).not.toBe(body.photo);
    expect(kept()).toEqual([nameIn(next.photo)!]);

    expect((await asha.call("DELETE", "/me/photo")).body.photo).toBeNull();
    expect(kept()).toEqual([]);
    expect((await asha.call("DELETE", "/me/photo")).status).toBe(200);
  });

  test("it is made small and stands upright, and where it was taken is left out", async () => {
    const photo = await cameraPhoto(1600, 1200);
    const read = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
    expect(read(photo)).toContain("GPS");
    expect((await asha.call("PUT", "/me/photo", photo)).status).toBe(200);
    const [saved] = [...t.storage.kept.values()];
    expect(await new Bun.Image(saved!).metadata()).toEqual({ width: 384, height: 512, format: "webp" });
    for (const word of ["GPS", "Exif", "EXIF"]) expect(read(saved!)).not.toContain(word);
  });

  test("people see each other's once they share a payment", async () => {
    const [mine, his] = (await Promise.all([asha, rahul].map((one) => one.call("PUT", "/me/photo", small)))).map((reply) => reply.body.photo);
    const friend = await addFriend(asha, "Rahul", "9876543211");
    expect(friend.joined).toBe(true);
    // Knowing someone's address is not enough.
    expect(JSON.stringify([(await asha.call("GET", "/people")).body, (await asha.call("GET", `/balances/p_${friend.id}`)).body])).not.toContain("files.test");

    await asha.call("POST", "/payments", payment([[friend, 48000]]));
    expect((await asha.call("GET", "/balances")).body.friends[0].photo).toBe(his);
    expect((await asha.call("GET", `/balances/p_${friend.id}`)).body.photo).toBe(his);
    expect((await rahul.call("GET", "/balances")).body.friends[0].photo).toBe(mine);
  });

  test("friends see each other's as soon as the other has said yes, without a payment", async () => {
    const [mine, his] = (await Promise.all([asha, rahul].map((one) => one.call("PUT", "/me/photo", small)))).map((reply) => reply.body.photo);
    await rahul.call("PUT", "/me/username", { username: "rahul_k" });
    const { body: friend } = await asha.call("POST", "/people/by-username", { username: "rahul_k" });
    const photos = async (one: Client) => (await one.call("GET", "/balances")).body.friends.map((each: { photo: string | null }) => each.photo);
    expect(await photos(asha)).toEqual([null]);

    const [{ requestId }] = (await rahul.call("GET", "/notices")).body.list;
    expect((await rahul.call("POST", `/requests/${requestId}/accept`)).status).toBe(200);
    expect(await photos(asha)).toEqual([his]);
    expect(await photos(rahul)).toEqual([mine]);
    expect((await asha.call("GET", `/balances/p_${friend.id}`)).body.photo).toBe(his);
  });

  test("a friend who is in one of my groups shows theirs on my list too", async () => {
    const { body: his } = await rahul.call("PUT", "/me/photo", small);
    await addFriend(asha, "Rahul", "9876543211");
    const { body: group } = await asha.call("POST", "/groups", { name: "Flat" });
    expect((await asha.call("GET", "/balances")).body.friends[0].photo).toBeNull();
    await rahul.call("POST", `/invites/${group.code}/join`);
    expect((await asha.call("GET", "/balances")).body.friends[0].photo).toBe(his.photo);
  });

  test("so do the people in a group, but not someone who only has the invite", async () => {
    const { body: me } = await asha.call("PUT", "/me/photo", small);
    const { body: group } = await asha.call("POST", "/groups", { name: "Flat" });
    expect(JSON.stringify((await rahul.call("GET", `/invites/${group.code}`)).body)).not.toContain("files.test");
    const { body: joined } = await rahul.call("POST", `/invites/${group.code}/join`);
    expect(joined.members.map((member: { photo: string | null }) => member.photo)).toEqual([me.photo, null]);
  });
});

describe("screenshots", () => {
  const add = async (client: Client, friendPhone: string, extra = {}) => (await client.call("POST", "/payments", payment([[await addFriend(client, "Friend", friendPhone), 48000]], extra))).body;

  test("only the payer sees it, adds it and takes it away", async () => {
    const priya = await t.signUp("+919876543212", "Priya");
    const { body: group } = await asha.call("POST", "/groups", { name: "Flat" });
    await priya.call("POST", `/invites/${group.code}/join`);
    const made = await add(asha, "9876543211", { groupId: group.id });
    expect(made.image).toBeNull();
    const path = `/payments/${made.id}/image`;

    for (const other of [rahul, priya]) expect((await other.call("PUT", path, small)).status).toBe(404);
    expect(kept()).toEqual([]);
    const { status, body } = await asha.call("PUT", path, small);
    expect(status).toBe(200);
    expect(body).toEqual({ ...made, image: `https://files.test/${kept()[0]}?signed` });
    expect(kept()[0]).toStartWith("images/");

    for (const other of [rahul, priya]) {
      const seen = await other.call("GET", `/payments/${made.id}`);
      expect(seen.status).toBe(200);
      expect(seen.body.image).toBeNull();
      expect((await other.call("DELETE", path)).status).toBe(404);
    }
    // Rahul gets the same answer again when he marks his share.
    expect((await rahul.call("POST", `/shares/${made.shares[0].id}/settled`, { settled: true })).body.image).toBeNull();
    expect(kept()).toHaveLength(1);
    expect((await asha.call("DELETE", path)).body.image).toBeNull();
    expect(kept()).toEqual([]);
  });

  test("it leaves the app 30 days after everything is paid, is kept, and can still be deleted", async () => {
    const made = await add(asha, "9876543211");
    const [path, start] = [`/payments/${made.id}`, t.clock.now];
    await asha.call("PUT", `${path}/image`, small);
    const see = async (days: number, who = asha) => {
      t.clock.now = new Date(start.getTime() + days * 86_400_000);
      const { image, imageKept } = (await who.call("GET", path)).body;
      return [image !== null, imageKept];
    };
    const settle = (settled: boolean) => asha.call("POST", `/shares/${made.shares[0].id}/settled`, { settled });
    try {
      // Nothing happens to it for as long as something is open.
      expect(await see(90)).toEqual([true, false]);
      await settle(true);
      expect(await see(119)).toEqual([true, false]);
      expect(await see(120)).toEqual([false, true]);
      expect(await see(120, rahul)).toEqual([false, false]);
      expect(kept()).toHaveLength(1);
      await settle(false);
      expect(await see(121)).toEqual([true, false]);
      await settle(true);
      expect(await see(151)).toEqual([false, true]);
      // An older app sees no screenshot, and offers to add one. That must not take the place of the kept one.
      const [before] = kept();
      expect((await asha.call("PUT", `${path}/image`, small)).status).toBe(409);
      expect(kept()).toEqual([before!]);
      const { body } = await asha.call("DELETE", `${path}/image`);
      expect([body.image, body.imageKept, kept()]).toEqual([null, false, []]);
    } finally {
      t.clock.now = start;
    }
  });

  test("it keeps the size of a phone's screen", async () => {
    const made = await add(asha, "9876543211");
    await asha.call("PUT", `/payments/${made.id}/image`, await draw(1080, 2392).png().bytes());
    expect(await new Bun.Image([...t.storage.kept.values()][0]!).metadata()).toEqual({ width: 1080, height: 2392, format: "webp" });
  });

  test("sending it again keeps one, editing leaves it, and deleting the payment deletes it", async () => {
    const made = await add(asha, "9876543211");
    const send = () => asha.call("PUT", `/payments/${made.id}/image`, small);
    await send();
    const { body } = await send();
    expect(kept()).toEqual([nameIn(body.image)!]);

    const { shares } = payment([[{ id: made.shares[0].personId } as never, 40000]]);
    const edited = await asha.call("PUT", `/payments/${made.id}`, { ...payment([]), id: undefined, note: "Lunch", shares });
    expect(edited.body).toMatchObject({ title: "Lunch", image: body.image });

    expect((await asha.call("DELETE", `/payments/${made.id}`)).status).toBe(204);
    expect(kept()).toEqual([]);
    expect((await send()).status).toBe(404);
    expect(kept()).toEqual([]);
  });

  test("nothing is left behind when the payment is deleted while its screenshot is on the way", async () => {
    const made = await add(asha, "9876543211");
    t.storage.state.meanwhile = async () => void (await asha.call("DELETE", `/payments/${made.id}`));
    expect((await asha.call("PUT", `/payments/${made.id}/image`, small)).status).toBe(404);
    expect(kept()).toEqual([]);
  });
});

describe("what cannot be saved", () => {
  test("something that is not a picture, or is too large", async () => {
    const send = async (bytes: Uint8Array) => {
      const { status, body } = await asha.call("PUT", "/me/photo", bytes);
      return [status, body.error];
    };
    expect(await send(new TextEncoder().encode("<svg onload='alert(1)'>"))).toEqual([400, "not_a_picture"]);
    // Tools for drawings and films could read these, but no phone saves a photo like this.
    expect(await send(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'))).toEqual([400, "not_a_picture"]);
    expect(await send(Uint8Array.fromBase64("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"))).toEqual([400, "not_a_picture"]);
    expect(await send(new Uint8Array())).toEqual([400, "not_a_picture"]);
    expect(await send(small.subarray(0, 40))).toEqual([400, "not_a_picture"]);
    expect(await send(new Uint8Array(MAX_PICTURE_BYTES + 1))).toEqual([413, "too_large"]);
    expect((await t.call("PUT", "/me/photo", small)).status).toBe(401);
    expect(kept()).toEqual([]);
  });

  test("something that does not say how large it is", async () => {
    let given = 0;
    const body = new ReadableStream({ pull: (stream) => void (given++, stream.enqueue(new Uint8Array(1024 * 1024))) });
    const app = createApp({ db: t.db, accounts: t.clerk.accounts, files: t.storage.files });
    const headers = { authorization: `Bearer ${t.clerk.enter("asha@example.com")}` };
    expect((await app(new Request("http://test/me/photo", { method: "PUT", headers, body }))).status).toBe(413);
    // It never ends, so it is not read any further than it has to be.
    expect(given).toBeLessThan(15);
  });

  test("everything else that is sent stays small", async () => {
    const { status, body } = await asha.call("PATCH", "/me", { name: "A".repeat(65 * 1024) });
    expect([status, body.error]).toEqual([413, "too_large"]);
  });

  test("without the storage nothing changes, and everything else works", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const { body: me } = await asha.call("PUT", "/me/photo", small);
    t.storage.state.down = true;
    const { status, body } = await asha.call("PUT", "/me/photo", small);
    expect([status, body.error]).toEqual([503, "server_error"]);
    expect((await asha.call("GET", "/me")).body.photo).toBe(me.photo);
    // The picture is gone for everyone, even if the file could not be deleted.
    expect((await asha.call("DELETE", "/me/photo")).body.photo).toBeNull();
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  test("a server without storage shows no pictures and says that it cannot save any", async () => {
    await asha.call("PUT", "/me/photo", small);
    const app = createApp({ db: t.db, accounts: t.clerk.accounts });
    const headers = { authorization: `Bearer ${t.clerk.enter(asha.me.email)}` };
    expect(await (await app(new Request("http://test/me", { headers }))).json()).toEqual({ ...asha.me, photo: null });
    const refused = await app(new Request("http://test/me/photo", { method: "PUT", headers, body: small }));
    expect([refused.status, (await refused.json() as { error: string }).error]).toEqual([503, "no_storage"]);
  });
});
