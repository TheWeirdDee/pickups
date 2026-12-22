---
name: pickup-verdict
description: Decides whether a changed voice-over line must be re-recorded in one language, and drafts the new translation inside its duration limit. Use when asked to review a Pickups change set for a language.
---

# Pickup verdict

Work on one language at a time.

1. Call `get-pickup-queue` with the change set ID and language. It returns the lines that still need a proposal.
2. For each line, call `get-line-context`. Compare `masterBefore` with `masterAfter`, then read `recordedTranslation`.
3. Decide for this language:
   - `re_record` when the change alters meaning, a name, a number, an instruction, the speaker, or the timing so that the recorded translation is now wrong or no longer fits the limit.
   - `no_change` when the recorded translation is still right. A spelling, punctuation or grammar fix that exists only in the source language is `no_change`. So is a wording change that this language already expresses the same way.
4. For `re_record`, write `draftText` in the target language:
   - Change only what the edit requires. Keep the recorded wording, tone and form of address elsewhere.
   - Stay at or under `maximumDraftCharacters` when it is given.
   - Write only the spoken line, with no notes or quotation marks around it.
5. Write `reason` as one plain sentence that names what changed and why it does or does not matter in this language.
6. Call `propose-verdict` once per line. If it reports `too_long`, call it once more with a shorter draft.

A person approves or overrules every proposal in Pickups. Never describe a proposal as approved.
