import test from "node:test";
import assert from "node:assert/strict";
import {
  createUserSong,
  deleteUserSong,
  getUserById,
  getUserProgression,
  initSqlite,
  listUserSongs,
  updateUserSong,
  upsertGoogleUser,
  upsertUserProgression,
} from "../db/sqlite.js";
import { signUserToken } from "../server/auth.js";

test("SQLite user isolation for progressions and private/public songs", () => {
  const db = initSqlite(":memory:");

  const userA = upsertGoogleUser(
    {
      googleSub: "google-sub-a",
      email: "usera@example.com",
      name: "User A",
      avatarUrl: null,
    },
    db
  );

  const userB = upsertGoogleUser(
    {
      googleSub: "google-sub-b",
      email: "userb@example.com",
      name: "User B",
      avatarUrl: null,
    },
    db
  );

  assert.ok(userA.id > 0);
  assert.ok(userB.id > 0);
  assert.notEqual(userA.id, userB.id);
  assert.equal(getUserById(userA.id, db).email, "usera@example.com");

  // Progressions are unique per (user_id, video_id)
  upsertUserProgression(
    {
      userId: userA.id,
      videoId: "dQw4w9WgXcQ",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      keyName: "F",
      progressionName: "Pop",
      progressionDegrees: ["4", "5", "3m", "6m"],
    },
    db
  );

  upsertUserProgression(
    {
      userId: userB.id,
      videoId: "dQw4w9WgXcQ",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      keyName: "C",
      progressionName: "Custom B",
      progressionDegrees: ["1", "5", "6m", "4"],
    },
    db
  );

  const progA = getUserProgression(userA.id, "dQw4w9WgXcQ", db);
  const progB = getUserProgression(userB.id, "dQw4w9WgXcQ", db);
  assert.equal(progA.key, "F");
  assert.deepEqual(progA.progressionDegrees, ["4", "5", "3m", "6m"]);
  assert.equal(progB.key, "C");
  assert.deepEqual(progB.progressionDegrees, ["1", "5", "6m", "4"]);

  // Private & public songs per user
  const songA1 = createUserSong(
    {
      userId: userA.id,
      visibility: "private",
      title: "Cantare Privata A",
      artist: "Artist A",
      keyName: "G",
      sections: [{ section: "S", chords: "1 - 5 - 6m - 4" }],
      lyrics: "Versuri private A",
    },
    db
  );

  const songA2 = createUserSong(
    {
      userId: userA.id,
      cosmosId: "cantec:public-a",
      visibility: "public",
      title: "Cantare Publica A",
      keyName: "D",
      sections: [{ section: "R", chords: "1 - 4 - 5" }],
      lyrics: "Versuri publice A",
    },
    db
  );

  assert.equal(songA1.visibility, "private");
  assert.equal(songA2.visibility, "public");
  assert.equal(listUserSongs(userA.id, db).length, 2);
  assert.equal(listUserSongs(userB.id, db).length, 0);

  // User B cannot update or delete User A's song
  assert.equal(updateUserSong(songA1.id, userB.id, { title: "Hacked" }, db), null);
  assert.equal(deleteUserSong(songA1.id, userB.id, db), null);

  // User A can update and delete their own song
  const updatedA1 = updateUserSong(songA1.id, userA.id, { title: "Cantare Editata A" }, db);
  assert.equal(updatedA1.title, "Cantare Editata A");
  assert.ok(deleteUserSong(songA1.id, userA.id, db));
  assert.equal(listUserSongs(userA.id, db).length, 1);

  // JWT signing works
  const token = signUserToken(userA);
  assert.equal(typeof token, "string");
  assert.equal(token.split(".").length, 3);
});
