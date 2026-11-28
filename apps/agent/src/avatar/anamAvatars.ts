/**
 * Anam stock avatar per persona (#93, D-RM3). Re-picked in #106 against the persona demographics of #101
 * (Nemotron-Personas-Germany: age, sex, `migrationBackground` "Ohne Einwanderungsgeschichte" for all six,
 * occupation, household) plus biography and mood. Only Anam's stock Cara 4 avatars (121, `GET /v1/avatars`) are used;
 * neutral-expression sources preferred (Anam: smiling sources limit the Director Notes cue range). All support
 * `cara-4.1-express`. `ANAM_AVATAR_ID` in the env overrides this table for every persona (manual tries).
 * Remaining compromises: the stock set has no working-clothes men over 50 (Frank, Tom wear shirt / suit).
 */
export const ANAM_AVATARS: Readonly<Record<string, { avatarId: string; name: string }>> = {
  // angina-stable-001
  // Frank Miller, 58, goods dispatcher (Warendisponent), stoic minimiser: plain shirt, neutral face (was Martin, suit).
  "P-downplayer": { avatarId: "a64dd018-7dff-4f86-a623-0230f71fffa6", name: "Harold" },
  // Linda Hoffmann, 61, kindergarten assistant, widowed, anxious: age-matched (was Julia, looked ~48).
  "P-worrier": { avatarId: "88b848a4-bb3e-4b08-85d5-57bea60e0012", name: "Paige" },
  // pneumonia-cap-001
  // Margaret Klein, 71, retired teacher, cheerful despite illness: home setting.
  "P-chatty": { avatarId: "f1135251-ff04-47c8-b4de-01dd2320513b", name: "Marie (home)" },
  // Walter Klein, 74, retired, withdrawn: oldest male stock avatar.
  "P-withdrawn": { avatarId: "81b70170-2e80-4e4b-a6fb-e04ac110dc4b", name: "William (lean)" },
  // t2dm-newonset-001
  // Tom Berger, 52, restaurant host / owner, impatient: youngest-looking 50+ man, serious neutral face.
  "P-impatient": { avatarId: "19d18eb0-5346-4d50-a77f-26b3723ed79d", name: "Richard (table)" },
  // Sabine Wolf, 54, chef de partie, distrustful and tired: neutral, guarded look.
  "P-distrustful": { avatarId: "a7fe242b-9ab6-43a7-a31b-514d9606bc14", name: "Maria" },
};
