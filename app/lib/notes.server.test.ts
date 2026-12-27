import { describe, it, expect, beforeEach } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { getNote, listNotes, saveNote } from "./notes.server";

const NOW = new Date(2026, 9, 6, 12, 0, 0);
const LATER = new Date(2026, 9, 6, 13, 0, 0);
const LATEST = new Date(2026, 9, 6, 14, 0, 0);

let db: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;
let lessonIds: number[];

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  const module = db
    .insert(schema.modules)
    .values({ courseId: base.course.id, title: "Basics", position: 1 })
    .returning()
    .get();
  lessonIds = [1, 2].map(
    (position) =>
      db
        .insert(schema.lessons)
        .values({ moduleId: module.id, title: `Lesson ${position}`, position })
        .returning()
        .get().id
  );
});

describe("saving a Note", () => {
  it("creates it with the body trimmed and otherwise as typed", () => {
    saveNote(
      db,
      base.user.id,
      lessonIds[0],
      "  # not *Markdown*\nline 2 ",
      NOW
    );

    expect(getNote(db, base.user.id, lessonIds[0])).toMatchObject({
      body: "# not *Markdown*\nline 2",
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
  });

  it("replaces the body and moves only the last edited time on", () => {
    saveNote(db, base.user.id, lessonIds[0], "First", NOW);
    saveNote(db, base.user.id, lessonIds[0], "Second", LATER);

    expect(listNotes(db, base.user.id)).toHaveLength(1);
    expect(getNote(db, base.user.id, lessonIds[0])).toMatchObject({
      body: "Second",
      createdAt: NOW.toISOString(),
      updatedAt: LATER.toISOString(),
    });
  });

  it("accepts exactly 2000 characters", () => {
    expect(
      saveNote(db, base.user.id, lessonIds[0], "a".repeat(2000), NOW)
    ).toMatchObject({ ok: true });
  });

  it("refuses 2001 characters and keeps the existing Note", () => {
    saveNote(db, base.user.id, lessonIds[0], "Keep me", NOW);

    expect(
      saveNote(db, base.user.id, lessonIds[0], "a".repeat(2001), LATER)
    ).toEqual({ ok: false, error: "Note must be 2000 characters or fewer" });
    expect(getNote(db, base.user.id, lessonIds[0])?.body).toBe("Keep me");
  });

  it("deletes only the Student's own Note when the body is empty", () => {
    saveNote(db, base.user.id, lessonIds[0], "Mine", NOW);
    saveNote(db, base.instructor.id, lessonIds[0], "Theirs", NOW);

    expect(saveNote(db, base.user.id, lessonIds[0], "  ", LATER)).toEqual({
      ok: true,
      note: null,
    });
    expect(getNote(db, base.user.id, lessonIds[0])).toBeUndefined();
    expect(getNote(db, base.instructor.id, lessonIds[0])?.body).toBe("Theirs");
  });

  it("has the database refuse a second Note on the same Lesson", () => {
    const row = { userId: base.user.id, lessonId: lessonIds[0], body: "Hi" };
    db.insert(schema.notes).values(row).run();
    expect(() => db.insert(schema.notes).values(row).run()).toThrow(/UNIQUE/);
  });
});

describe("listing Notes", () => {
  it("lists only the Student's own, last edited first, with Lesson and Course", () => {
    saveNote(db, base.user.id, lessonIds[0], "One", NOW);
    saveNote(db, base.user.id, lessonIds[1], "Two", LATER);
    saveNote(db, base.user.id, lessonIds[0], "One again", LATEST);
    saveNote(db, base.instructor.id, lessonIds[0], "Not yours", LATEST);

    const course = { courseTitle: "Test Course", courseSlug: "test-course" };
    expect(listNotes(db, base.user.id)).toMatchObject([
      { body: "One again", lessonTitle: "Lesson 1", ...course },
      { body: "Two", lessonTitle: "Lesson 2", ...course },
    ]);
  });
});
