import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import mongoose from "mongoose";
import { io, Socket } from "socket.io-client";
import { makeCouple, start, stop, tokenFor } from "./helper";
import { initSockets, revalidateSessions } from "../src/sockets";
import { User } from "../src/models/User";
import { Relationship } from "../src/models/Relationship";
import { Movie } from "../src/models/Movie";

let base = "";
before(async () => {
  base = await start((server) => void initSockets(server));
});
after(stop);

type Client = Socket & { seen: { event: string; data: any }[] };
const open: Client[] = [];
afterEach(async () => {
  open.splice(0).forEach((s) => s.disconnect());
  await delay(100);
});

async function connect(userId: unknown): Promise<Client> {
  const socket = io(base, {
    auth: { token: tokenFor(userId) },
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
  }) as Client;
  socket.seen = [];
  socket.onAny((event, data) => socket.seen.push({ event, data }));
  open.push(socket);
  await new Promise<void>((done, fail) => {
    socket.once("connect", () => done());
    socket.once("connect_error", fail);
  });
  return socket;
}

const got = (s: Client, event: string) => s.seen.filter((e) => e.event === event).map((e) => e.data);

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await delay(10);
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** Long enough for anything already emitted to have been handled. */
const settle = () => delay(250);

async function join(socket: Client, relationshipId: unknown): Promise<void> {
  const count = got(socket, "cinema_session_state").length;
  socket.emit("join_cinema", { relationshipId: String(relationshipId) });
  await until(() => got(socket, "cinema_session_state").length > count, "session state");
}

const movie = (movieId: string) => ({ movieId, movieTitle: movieId, movieType: "movie" });

test("another couple's room cannot be joined, read or changed", async () => {
  const one = await makeCouple("room-one");
  const two = await makeCouple("room-two");
  const rel = String(one.relationship._id);
  const [a, b, outsider] = [await connect(one.a._id), await connect(one.b._id), await connect(two.a._id)];
  await join(a, rel);
  await join(b, rel);

  outsider.emit("join_cinema", { relationshipId: rel });
  outsider.emit("start_cinema", { relationshipId: rel, ...movie("intruder") });
  outsider.emit("cinema_select_movie", { relationshipId: rel, ...movie("intruder") });
  outsider.emit("cinema_chat", { relationshipId: rel, text: "hi", senderName: "ana" });
  outsider.emit("cinema_countdown", { relationshipId: rel });
  outsider.emit("cinema_start_show", { relationshipId: rel });
  outsider.emit("leave_cinema", { relationshipId: rel });
  a.emit("cinema_chat", { relationshipId: rel, text: "private", senderName: "ana" });
  await settle();

  assert.equal(got(outsider, "cinema_chat_received").length, 0);
  assert.equal(got(outsider, "cinema_session_state").length, 0);
  assert.deepEqual(got(b, "cinema_chat_received").map((m) => m.text), ["private"]);
  assert.equal(got(a, "cinema_chat_received").length, 0);
  assert.equal(got(a, "cinema_countdown").length, 0);
  assert.equal(got(a, "cinema_show_started").length, 0);
  assert.equal(got(a, "partner_left_cinema").length, 0);
  assert.equal(got(a, "cinema_session_state").at(-1).movieId, "");
});

test("a missing or empty join payload grants nothing and breaks nothing", async () => {
  const { a: userA, relationship } = await makeCouple("no-payload");
  const a = await connect(userA._id);

  a.emit("join_cinema");
  a.emit("join_cinema", {});
  a.emit("start_cinema", movie("m1"));
  a.emit("cinema_chat");
  await settle();
  assert.equal(got(a, "cinema_session_state").length, 0);

  await join(a, relationship._id);
});

test("events sent straight after joining are kept, in order", async () => {
  const { a: userA, b: userB, relationship } = await makeCouple("eager");
  const rel = String(relationship._id);
  const [a, b] = [await connect(userA._id), await connect(userB._id)];
  await join(b, rel);

  a.emit("join_cinema", { relationshipId: rel });
  a.emit("start_cinema", { relationshipId: rel, ...movie("first") });
  a.emit("cinema_select_movie", { relationshipId: rel, ...movie("second") });
  a.emit("cinema_start_show", { relationshipId: rel });
  await until(() => got(b, "cinema_show_started").length === 1, "show start");
  await settle();

  const last = got(b, "cinema_session_state").at(-1);
  assert.equal(last.movieId, "second");
  assert.equal(got(b, "cinema_started_alert").length, 1);
  assert.equal(got(b, "partner_joined_cinema").length, 1);
});

test("a movie started from the watchlist, before joining, is waiting in the room", async () => {
  const { a: userA, b: userB, relationship } = await makeCouple("watchlist");
  const rel = String(relationship._id);
  const [a, b] = [await connect(userA._id), await connect(userB._id)];

  a.emit("start_cinema", { relationshipId: rel, ...movie("queued") });
  await until(() => got(b, "cinema_started_alert").length === 1, "alert");
  a.emit("join_cinema", { relationshipId: rel });
  await until(() => got(a, "cinema_session_state").length > 0, "session state");

  assert.equal(got(a, "cinema_session_state").at(-1).movieId, "queued");
});

test("leaving and rejoining at once ends up in the room", async () => {
  const { a: userA, b: userB, relationship } = await makeCouple("rejoin");
  const rel = String(relationship._id);
  const [a, b] = [await connect(userA._id), await connect(userB._id)];
  await join(a, rel);
  await join(b, rel);

  a.emit("leave_cinema", { relationshipId: rel });
  a.emit("join_cinema", { relationshipId: rel });
  await settle();

  assert.equal(got(b, "cinema_session_state").at(-1).participants.length, 2);
});

test("a film outlives a lost connection, but not leaving or a long break", async () => {
  const { a: userA, relationship } = await makeCouple("filmcopy");
  const rel = String(relationship._id);
  const copies = mongoose.connection.collection<{ _id: string; at: Date }>("cinemacopies");
  const saved = () => copies.findOne({ _id: rel });
  const film = async () => {
    const a = await connect(userA._id);
    await join(a, rel);
    return { a, session: got(a, "cinema_session_state").at(-1) };
  };
  const drop = async (a: Client) => {
    a.disconnect();
    await settle();
  };

  const { a: first } = await film();
  first.emit("start_cinema", { relationshipId: rel, ...movie("kept") });
  first.emit("cinema_state_change", { relationshipId: rel, status: "playing", currentTime: 1200 });
  await settle();
  await drop(first);

  const back = await film();
  assert.equal(back.session.movieId, "kept");
  assert.equal(back.session.currentTime, 1200);
  assert.deepEqual(back.session.participants, [String(userA._id)]);

  await drop(back.a);
  await copies.updateOne({ _id: rel }, { $set: { at: new Date(Date.now() - 10 * 60_000) } });
  const late = await film();
  assert.equal(late.session.movieId, "");

  late.a.emit("start_cinema", { relationshipId: rel, ...movie("left") });
  await settle();
  await drop(late.a);
  assert.ok(await saved());
  const last = await film();
  last.a.emit("leave_cinema", { relationshipId: rel });
  await settle();
  assert.equal(await saved(), null);
});

test("a couple linked after the socket connected can use the room", async () => {
  const user = await User.create({ name: "late", email: "late@example.test", passwordHash: "x" });
  const socket = await connect(user._id);
  socket.emit("cinema_reaction", { emoji: "x" });
  await settle();

  const relationship = await Relationship.create({ user1: user._id, inviteCode: "late" });
  await User.updateOne({ _id: user._id }, { relationshipId: relationship._id });

  await join(socket, relationship._id);
});

test("the sender name comes from the account, not the message", async () => {
  const { a: userA, b: userB, relationship } = await makeCouple("names");
  await User.updateOne({ _id: userA._id }, { name: "Ana Marie" });
  const rel = String(relationship._id);
  const [a, b] = [await connect(userA._id), await connect(userB._id)];
  await join(a, rel);
  await join(b, rel);

  a.emit("cinema_chat", { relationshipId: rel, text: "hello", senderName: "Somebody", type: "sticker" });
  a.emit("cinema_send_cuddle", { relationshipId: rel, senderName: "Somebody" });
  await until(() => got(b, "cinema_cuddle_received").length === 1, "cuddle");

  const [chat] = got(b, "cinema_chat_received");
  assert.deepEqual(
    { text: chat.text, senderName: chat.senderName, type: chat.type, userId: chat.userId },
    { text: "hello", senderName: "Ana", type: "sticker", userId: String(userA._id) }
  );
  assert.equal(got(b, "cinema_cuddle_received")[0].senderName, "Ana Marie");
});

test("a resolved link only changes the couple's own movies", async () => {
  const one = await makeCouple("links-one");
  const two = await makeCouple("links-two");
  const film = await Movie.create({ title: "Film", relationshipId: one.relationship._id, userId: one.a._id });
  const linkOf = async (id: unknown) => (await Movie.findById(id))!.watchLink;

  const outsider = await connect(two.a._id);
  outsider.emit("cinema_resolve_link_response", { movieId: String(film._id), watchLink: "https://example.test/bad" });
  await settle();
  assert.equal(await linkOf(film._id), undefined);

  const partner = await connect(one.b._id);
  const rel = String(one.relationship._id);
  await join(partner, rel);
  partner.emit("start_cinema", { relationshipId: rel, ...movie(String(film._id)) });
  await until(() => got(partner, "cinema_session_state").length === 2, "film selected");
  partner.emit("cinema_resolve_link_response", { movieId: String(film._id), watchLink: "https://example.test/ok" });
  await until(() => got(partner, "movie_updated").length === 1, "movie update");
  assert.equal(await linkOf(film._id), "https://example.test/ok");
  assert.equal(got(partner, "cinema_session_state").length, 3);
  assert.equal(got(partner, "cinema_session_state").at(-1).watchLink, "https://example.test/ok");

  const solo = await User.create({ name: "solo", email: "solo@example.test", passwordHash: "x" });
  const own = await Movie.create({ title: "Own", relationshipId: solo._id, userId: solo._id });
  const single = await connect(solo._id);
  single.emit("cinema_resolve_link_response", { movieId: String(own._id), watchLink: "https://example.test/own" });
  await until(() => got(single, "movie_updated").length === 1, "own movie update");
  assert.equal(await linkOf(own._id), "https://example.test/own");
});

test("a partner stays online until their last device leaves", async () => {
  const { a: userA, b: userB } = await makeCouple("presence");
  const a = await connect(userA._id);
  const states = () => got(a, "partner_presence").map((p) => p.online);
  const ask = async () => {
    const count = states().length;
    a.emit("presence_check");
    await until(() => states().length > count, "presence reply");
    return states().at(-1);
  };
  assert.equal(await ask(), false);

  const phone = await connect(userB._id);
  await until(() => states().at(-1) === true, "online");
  const laptop = await connect(userB._id);
  await settle();
  assert.deepEqual(states(), [false, true]);

  phone.disconnect();
  await settle();
  assert.deepEqual(states(), [false, true]);
  assert.equal(await ask(), true);

  laptop.disconnect();
  await until(() => states().at(-1) === false, "offline");
  assert.deepEqual(states(), [false, true, true, false]);
});

test("someone without a partner is told nobody is online", async () => {
  const user = await User.create({ name: "one", email: "one@example.test", passwordHash: "x" });
  const socket = await connect(user._id);
  socket.emit("presence_check");
  await until(() => got(socket, "partner_presence").length === 1, "presence reply");
  assert.deepEqual(got(socket, "partner_presence"), [{ online: false }]);
});

test("leaving the cinema is announced once, when the last device leaves", async () => {
  const { a: userA, b: userB, relationship } = await makeCouple("departure");
  const a = await connect(userA._id);
  const phone = await connect(userB._id);
  const laptop = await connect(userB._id);
  for (const socket of [a, phone, laptop]) await join(socket, relationship._id);
  const left = () => got(a, "partner_left_cinema").length;
  const leave = (socket: Client) => socket.emit("leave_cinema", { relationshipId: String(relationship._id) });

  leave(phone);
  await settle();
  assert.equal(left(), 0);
  leave(laptop);
  await until(() => left() === 1, "departure");
  phone.disconnect();
  laptop.disconnect();
  await settle();
  assert.equal(left(), 1);
});

test("a session revoked directly in the database is dropped; a database error drops nobody", async (t) => {
  const { a: userA, b: userB } = await makeCouple("revoked");
  const [a, b] = [await connect(userA._id), await connect(userB._id)];

  const broken = t.mock.method(User, "find", () => { throw new Error("database down"); });
  t.mock.method(console, "error", () => {});
  await revalidateSessions();
  await settle();
  assert.deepEqual([a.connected, b.connected], [true, true]);
  broken.mock.restore();

  await User.collection.updateOne({ _id: userA._id }, { $inc: { tokenVersion: 1 } });
  await revalidateSessions();
  await until(() => !a.connected, "disconnect");
  assert.equal(b.connected, true);
});

test("nothing moves a partner's tab, while playback events still pass", async () => {
  const { a: userA, b: userB } = await makeCouple("tabs");
  const [a, b] = [await connect(userA._id), await connect(userB._id)];
  a.emit("extension_url_change", { url: "https://example.test/elsewhere" });
  a.emit("extension_video_control", { action: "play", time: 1 });
  await until(() => got(b, "extension_video_controlled").length === 1, "playback");
  await settle();
  assert.equal(got(b, "extension_url_changed").length, 0);
});

test("the Cinema session keeps the film's position, and ignores playback without a time", async () => {
  const couple = await makeCouple("room-position");
  const rel = String(couple.relationship._id);
  const [a, b] = [await connect(couple.a._id), await connect(couple.b._id)];
  await join(a, rel);
  await join(b, rel);
  a.emit("start_cinema", { relationshipId: rel, ...movie("film") });
  await settle();
  /** What someone joining now is told. */
  const stored = async () => {
    await join(b, rel);
    return got(b, "cinema_session_state").at(-1);
  };

  a.emit("cinema_state_change", { relationshipId: rel, status: "playing", currentTime: 40 });
  a.emit("extension_video_control", { action: "play", time: 100 });
  await until(() => got(b, "extension_video_controlled").length === 1, "play forwarded");
  a.emit("extension_video_control", { action: "seek", time: 200 });
  await until(() => got(b, "extension_video_controlled").length === 2, "seek forwarded");

  a.emit("cinema_state_change", { relationshipId: rel, status: "paused" });
  a.emit("cinema_state_change", { relationshipId: rel, status: "paused", currentTime: null });
  a.emit("extension_video_control", { action: "pause" });
  a.emit("extension_video_control", { action: "seek", time: "7" });
  await settle();
  let session = await stored();
  assert.equal(session.status, "playing");
  assert.equal(session.currentTime, 40);
  assert.equal(session.played, true);
  assert.equal(session.film.currentTime, 200);
  assert.equal(session.film.status, "playing");
  assert.equal(got(b, "extension_video_controlled").length, 2);

  // A language switch carries no position and is still passed on.
  a.emit("extension_video_control", { action: "switch_language", language: "dub", time: 0 });
  await until(() => got(b, "extension_video_controlled").length === 3, "language forwarded");
  assert.equal((await stored()).film.currentTime, 200);

  a.emit("cinema_change_source", { relationshipId: rel, watchLink: "https://example.test/other", sourceKey: "default" });
  await settle();
  session = await stored();
  assert.equal(session.film, null);
});

test("a changed source or episode starts the showing over and keeps the room", async () => {
  const couple = await makeCouple("room-over");
  const rel = String(couple.relationship._id);
  const [a, b] = [await connect(couple.a._id), await connect(couple.b._id)];
  a.emit("start_cinema", { relationshipId: rel, ...movie("show"), watchLink: "https://example.test/one" });
  await settle();
  await join(a, rel);
  await join(b, rel);
  a.emit("cinema_ready_toggle", { relationshipId: rel, ready: true });
  b.emit("cinema_ready_toggle", { relationshipId: rel, ready: true });
  await settle();
  const latest = () => got(b, "cinema_session_state").at(-1);
  const watch = async () => {
    a.emit("cinema_state_change", { relationshipId: rel, status: "playing", currentTime: 1200 });
    a.emit("extension_video_control", { action: "play", time: 1200 });
    await settle();
  };
  const assertStartedOver = (since: number) => {
    const session = latest();
    assert.deepEqual([session.status, session.currentTime, session.played, session.film], ["paused", 0, false, null]);
    assert.ok(session.resetAt >= since);
    assert.equal(session.showStarted, true);
    assert.equal(session.participants.length, 2);
    assert.equal(session.readyUsers.length, 2);
  };

  await watch();
  const start = b.seen.length;
  let since = Date.now();
  a.emit("cinema_change_source", { relationshipId: rel, watchLink: "https://example.test/two", sourceKey: "default" });
  await settle();
  assertStartedOver(since);
  assert.deepEqual(b.seen.slice(start).filter(({ event }) => event.startsWith("cinema_")).map(({ event }) => event),
    ["cinema_source_changed", "cinema_session_state"]);

  await watch();
  since = Date.now();
  a.emit("extension_video_control", { action: "switch_episode", episode: "Ep 2", time: 0 });
  await until(() => got(b, "extension_video_controlled").at(-1)?.episode === "Ep 2", "episode forwarded");
  await settle();
  assertStartedOver(since);
  assert.equal(latest().episode, "Ep 2");
});

test("numbered episode labels keep the provider's padding in commands and snapshots", async () => {
  const couple = await makeCouple("episode-padding");
  const rel = String(couple.relationship._id);
  const [a, b] = [await connect(couple.a._id), await connect(couple.b._id)];
  await join(a, rel);
  await join(b, rel);
  a.emit("extension_video_control", { action: "switch_episode", episode: "Ep 02", time: 0 });
  await until(() => got(b, "extension_video_controlled").at(-1)?.episode === "Ep 02", "padded command");
  assert.equal(got(b, "cinema_session_state").at(-1).episode, "Ep 02");
  a.emit("extension_video_control", { action: "switch_episode", episode: "auto", time: 0 });
  await until(() => got(b, "extension_new_showing").length === 1, "automatic next");
  await join(b, rel);
  assert.equal(got(b, "cinema_session_state").at(-1).episode, "Ep 03");
});

test("a player that moved on by itself starts over without telling an older extension to seek", async () => {
  const couple = await makeCouple("room-auto");
  const rel = String(couple.relationship._id);
  const [a, b] = [await connect(couple.a._id), await connect(couple.b._id)];
  a.emit("start_cinema", { relationshipId: rel, ...movie("series"), watchLink: "https://example.test/series" });
  await settle();
  await join(a, rel);
  await join(b, rel);
  a.emit("extension_video_control", { action: "play", time: 1400, length: 1420 });
  await settle();
  assert.equal(got(b, "cinema_session_state").length, 1);
  const before = got(b, "extension_video_controlled").length;
  a.emit("extension_video_control", { action: "switch_episode", episode: "auto", time: 0, length: 1500, playing: true });
  await until(() => got(b, "extension_new_showing").at(-1)?.length === 1500, "new showing forwarded");
  await settle();
  const { film } = got(b, "cinema_session_state").at(-1);
  assert.deepEqual([film.status, film.currentTime, film.length], ["playing", 0, 1500]);
  assert.equal(got(b, "extension_video_controlled").length, before);
});

test("episode snapshots keep only absolute labels and automatic play only updates the new showing", async () => {
  const couple = await makeCouple("episode-snapshot");
  const rel = String(couple.relationship._id);
  const [a, b] = [await connect(couple.a._id), await connect(couple.b._id)];
  await join(a, rel);
  await join(b, rel);
  const states = () => got(b, "cinema_session_state");
  const latest = () => states().at(-1);
  const commands = () => got(b, "extension_video_controlled").length;
  const change = async (episode: string, expected?: string) => {
    const before = states().length;
    a.emit("extension_video_control", { action: "switch_episode", episode, time: 0,
      ...(episode === "auto" && { playing: false, length: 1500 }) });
    await until(() => states().length > before, episode);
    assert.equal(latest().episode, expected);
  };

  await change("Next ▸");
  await change("Ep 5", "Ep 5");
  a.emit("extension_video_control", { action: "pause", time: 600 });
  await until(() => commands() === 3, "pause");
  await join(b, rel);
  assert.deepEqual([latest().episode, latest().film.currentTime], ["Ep 5", 600]);
  await change("◂ Prev", "Ep 4");
  await change("Next ▸", "Ep 5");
  await change("auto", "Ep 6");
  assert.equal(latest().film.status, "paused");
  const before = commands();
  const play = { action: "play", retainOnly: true, time: 1 };
  b.emit("extension_video_control", play);
  await join(b, rel);
  assert.equal(latest().film.status, "paused");
  assert.equal(got(a, "extension_showing_started").length, 0);
  a.emit("extension_video_control", play);
  await until(() => latest().film.status === "playing", "automatic start");
  assert.deepEqual([latest().film.currentTime, latest().film.length], [1, 1500]);
  assert.deepEqual(got(b, "extension_showing_started"), [
    { userId: String(couple.a._id), time: 1, at: latest().film.at },
  ]);
  for (const payload of [
    { action: "switch_episode", episode: "Ep -1", time: 0 },
    { action: "switch_episode", episode: "auto", playing: "false", time: 0 },
    { action: "pause", retainOnly: true, time: 3 },
    { action: "play", retainOnly: "true", time: 4 },
    { action: "unknown", time: 5 },
    { ...play, time: 6 },
  ]) a.emit("extension_video_control", payload);
  await settle();
  await join(b, rel);
  assert.equal(commands(), before);
  assert.equal(got(b, "extension_showing_started").length, 1);
  assert.deepEqual([latest().episode, latest().film.currentTime], ["Ep 6", 1]);

  // A tab that takes over is told where things are, and nobody else is.
  const others = states().length;
  const mine = got(a, "cinema_session_state").length;
  a.emit("cinema_session_request");
  await until(() => got(a, "cinema_session_state").length > mine, "asked for the session");
  assert.equal(got(a, "cinema_session_state").at(-1).film.currentTime, 1);
  await settle();
  assert.equal(states().length, others);

  // The other player moving on at the same time is the same step.
  const seen = states().length;
  b.emit("extension_video_control", { action: "switch_episode", episode: "auto", time: 0, length: 1500 });
  await until(() => states().length > seen, "both moved on");
  assert.equal(latest().episode, "Ep 6");
  a.emit("extension_video_control", { action: "switch_language", language: "english", time: 90 });
  await until(() => got(b, "extension_video_controlled").at(-1)?.language === "english", "older language names");

  a.emit("cinema_change_source", { relationshipId: rel, watchLink: "https://example.test/show", sourceKey: "default" });
  await until(() => !latest().episode, "source cleared episode");
  await change("auto");
  await change("Ep 3", "Ep 3");
  a.emit("cinema_select_movie", { relationshipId: rel, ...movie("another") });
  await until(() => latest().movieId === "another", "movie selected");
  assert.equal(latest().episode, undefined);
});
