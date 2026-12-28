// Reviews written by people who have an account, one each, published by the owner of the site.
const ROLES = ["investor", "agent", "buyer"];
// Never a low score: hiding negative reviews would mislead buyers.
const REASONS = ["insult", "personal", "spam", "unrelated"];
const clean = (value) => typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim() : "";

/** The review as it may be kept, or null when something is missing. */
export function readReview({ stars, text, name, role, agree }) {
  const review = { stars, text: clean(text), name: clean(name), role };
  return agree === true && Number.isInteger(stars) && stars >= 1 && stars <= 5 && review.text.length >= 10 && review.text.length <= 600
    && review.name.length >= 1 && review.name.length <= 60 && ROLES.includes(role) ? review : null;
}

export function readDecision({ id, show, reason }) {
  if (typeof id !== "string" || typeof show !== "boolean" || (!show && !REASONS.includes(reason))) return null;
  return { id, status: show ? "shown" : "refused", reason: show ? null : reason };
}

export function reviewStore(ask) {
  const mine = async (user) => await ask("SELECT stars, text, name, role, status FROM reviews WHERE user_id = ?1", user).first();
  return {
    mine,
    /** A changed review is checked again. */
    async save(user, { stars, text, name, role }, now) {
      await ask(`INSERT INTO reviews (id, user_id, stars, text, name, role, status, written_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'waiting', ?7)
        ON CONFLICT (user_id) DO UPDATE SET id = ?1, stars = ?3, text = ?4, name = ?5, role = ?6, status = 'waiting', reason = NULL, written_at = ?7`, crypto.randomUUID(), user, stars, text, name, role, now).run();
      return mine(user);
    },
    remove: (user) => ask("DELETE FROM reviews WHERE user_id = ?1", user).run(),
    waiting: async () => (await ask("SELECT id, stars, text, name, role FROM reviews WHERE status = 'waiting' ORDER BY written_at LIMIT 50").all()).results,
    // The id changes with the text: a decision never applies to words that the owner has not read.
    decide: async ({ id, status, reason }) => Boolean(await ask("UPDATE reviews SET status = ?2, reason = ?3 WHERE id = ?1 AND status = 'waiting' RETURNING id", id, status, reason).first()),
    async shown() {
      const { count, average } = await ask("SELECT count(*) AS count, avg(stars) AS average FROM reviews WHERE status = 'shown'").first();
      const { results } = await ask("SELECT stars, text, name, role, written_at AS date FROM reviews WHERE status = 'shown' ORDER BY written_at DESC LIMIT 12").all();
      return { count, average, reviews: results };
    }
  };
}
