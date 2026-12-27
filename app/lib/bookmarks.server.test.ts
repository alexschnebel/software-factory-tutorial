import { describe, it, expect, beforeEach } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import {
  isBookmarked,
  listBookmarks,
  toggleBookmark,
} from "./bookmarks.server";

const NOW = new Date(2026, 9, 6, 12, 0, 0);
const LATER = new Date(2026, 9, 6, 13, 0, 0);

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

describe("toggling a Bookmark", () => {
  it("adds, removes, then adds it again without duplicates", () => {
    const [lessonId] = lessonIds;
    expect(isBookmarked(db, base.user.id, lessonId)).toBe(false);

    expect(toggleBookmark(db, base.user.id, lessonId, NOW)).toBe(true);
    expect(isBookmarked(db, base.user.id, lessonId)).toBe(true);

    expect(toggleBookmark(db, base.user.id, lessonId, NOW)).toBe(false);
    expect(isBookmarked(db, base.user.id, lessonId)).toBe(false);

    expect(toggleBookmark(db, base.user.id, lessonId, NOW)).toBe(true);
    expect(listBookmarks(db, base.user.id)).toHaveLength(1);
  });

  it("leaves another Student's Bookmark on the same Lesson alone", () => {
    const [lessonId] = lessonIds;
    toggleBookmark(db, base.instructor.id, lessonId, NOW);
    toggleBookmark(db, base.user.id, lessonId, NOW);
    toggleBookmark(db, base.user.id, lessonId, NOW);

    expect(isBookmarked(db, base.instructor.id, lessonId)).toBe(true);
  });

  it("has the database refuse a second Bookmark on the same Lesson", () => {
    const row = { userId: base.user.id, lessonId: lessonIds[0] };
    db.insert(schema.bookmarks).values(row).run();
    expect(() => db.insert(schema.bookmarks).values(row).run()).toThrow(
      /UNIQUE/
    );
  });
});

describe("listing Bookmarks", () => {
  it("lists only the Student's own, newest first, with Lesson and Course", () => {
    toggleBookmark(db, base.user.id, lessonIds[0], NOW);
    toggleBookmark(db, base.user.id, lessonIds[1], LATER);
    toggleBookmark(db, base.instructor.id, lessonIds[0], LATER);

    const course = { courseTitle: "Test Course", courseSlug: "test-course" };
    expect(listBookmarks(db, base.user.id)).toMatchObject([
      { lessonId: lessonIds[1], lessonTitle: "Lesson 2", ...course },
      { lessonId: lessonIds[0], lessonTitle: "Lesson 1", ...course },
    ]);
  });
});
