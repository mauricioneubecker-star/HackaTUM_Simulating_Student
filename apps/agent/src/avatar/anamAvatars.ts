/**
 * Anam stock avatar per persona (#93, D-RM3). **Provisional:** picked from Anam's stock Cara 4 avatars by name, age,
 * sex and biography only; re-pick once the detailed patient descriptions exist (#106). IDs from `GET /v1/avatars`.
 * `ANAM_AVATAR_ID` in the env overrides this table for every persona (manual tries).
 */
export const ANAM_AVATARS: Readonly<Record<string, { avatarId: string; name: string }>> = {
  // angina-stable-001
  "P-downplayer": { avatarId: "91e9e4d4-f0a2-49da-bad9-1d9bf77e62e7", name: "Martin" }, // Frank Miller, 58
  "P-worrier": { avatarId: "edcb8f1a-334f-4cdb-871c-5c513db806a7", name: "Julia (sofa)" }, // Linda Hoffmann, 61
  // pneumonia-cap-001
  "P-chatty": { avatarId: "f1135251-ff04-47c8-b4de-01dd2320513b", name: "Marie (home)" }, // Margaret Klein, 71
  "P-withdrawn": { avatarId: "81b70170-2e80-4e4b-a6fb-e04ac110dc4b", name: "William (lean)" }, // Walter Klein, 74
  // t2dm-newonset-001
  "P-impatient": { avatarId: "19d18eb0-5346-4d50-a77f-26b3723ed79d", name: "Richard (table)" }, // Tom Berger, 52
  "P-distrustful": { avatarId: "a7fe242b-9ab6-43a7-a31b-514d9606bc14", name: "Maria" }, // Sabine Wolf, 54
};
