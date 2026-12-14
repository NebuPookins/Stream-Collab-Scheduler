# Notes

- When adding a field to `Settings` (src/types.ts), existing users' saved data and old backups won't have it. Give it a default in `reviveStoreDates` (src/helpers/serializers.ts) and mark it optional in the `StoredStore` type, as `unansweredAskExpiryDays` does. Also add it to the empty-store default in src/storage.ts. Nothing catches a missing default, neither the type check nor a runtime error: the field is just `undefined` for those users.
- Whether a partner counts as "in" for a game (enough partners, streamed with, planned streams) goes through `isCommitted`/`committedAsks` in src/helpers/availability.ts, never `ask.confirmed === true`: a 👍 doesn't count once the game is down to one scheduled time the partner marked ✗. Likewise, "hasn't replied" is `!hasReplied(...)`, not `confirmed === null`.
- To check UI changes in a real browser without touching the user's data, see docs/learnings/ui-testing.md.
