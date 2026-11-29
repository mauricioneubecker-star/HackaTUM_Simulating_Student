/**
 * Anam stock avatar per persona (#93, D-RM3). Re-picked in #106 against the persona demographics of #101, and again for
 * Linda / Sabine / Tom after CM aligned their biographies with the dataset (#131)
 * (Nemotron-Personas-Germany: age, sex, `migrationBackground` "Ohne Einwanderungsgeschichte" for all six,
 * occupation, household) plus biography and mood. Only Anam's stock Cara 4 avatars (121, `GET /v1/avatars`) are used;
 * neutral-expression sources preferred (Anam: smiling sources limit the Director Notes cue range). All support
 * `cara-4.1-express`. `ANAM_AVATAR_ID` in the env overrides this table for every persona (manual tries).
 * Remaining compromises: the stock set has no working-clothes men over 50 (Frank wears shirt and tie).
 */
export const ANAM_AVATARS: Readonly<Record<string, { avatarId: string; name: string }>> = {
  // angina-stable-001
  // Frank Miller, 58, goods dispatcher (Warendisponent), stoic minimiser: plain shirt, neutral face (was Martin, suit).
  "P-downplayer": { avatarId: "a64dd018-7dff-4f86-a623-0230f71fffa6", name: "Harold" },
  // Linda Hoffmann, 61, kindergarten assistant, widowed, lives alone, anxious: casual cardigan at home, age-matched
  // (#131 re-pick; was Paige in a formal blazer, before that Julia, who looked ~48).
  "P-worrier": { avatarId: "c98240cb-78df-4ddf-a042-000ffa1821e6", name: "Eleanor" },
  // pneumonia-cap-001
  // Margaret Klein, 71, retired teacher, cheerful despite illness: home setting.
  "P-chatty": { avatarId: "f1135251-ff04-47c8-b4de-01dd2320513b", name: "Marie (home)" },
  // Walter Klein, 74, retired, withdrawn: oldest male stock avatar.
  "P-withdrawn": { avatarId: "81b70170-2e80-4e4b-a6fb-e04ac110dc4b", name: "William (lean)" },
  // t2dm-newonset-001
  // Tom Berger, 52, self-employed host and owner of a restaurant, impatient: front-of-house jacket, youngest-looking
  // 50+ man, serious neutral face (kept in the #131 re-pick).
  "P-impatient": { avatarId: "19d18eb0-5346-4d50-a77f-26b3723ed79d", name: "Richard (table)" },
  // Sabine Wolf, 54, chef de partie in a restaurant kitchen, distrustful and tired: dark work shirt, closest to kitchen
  // workwear (#131 re-pick; was Maria in an office). Compromise: a slight smile; guardedness comes from voice and cues.
  "P-distrustful": { avatarId: "7318f791-ef13-42d5-9d66-a33c50f1513b", name: "Susan" },
  // migraine case
  // Nina Becker, 32, project manager, overthinker: grey blazer, home setting.
  "P-overthinker": { avatarId: "ae2ea8c1-db28-47e3-b6ea-493e4ed3c554", name: "Layla (home)" },
  // Lea Hartmann, 29, surgical-ward nurse, pragmatic: cream cardigan, desk setting.
  "P-pragmatic": { avatarId: "bdaaedfa-00f2-417a-8239-8bb89adec682", name: "Astrid (desk)" },
};
