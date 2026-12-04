/**
 * Illustrative stock photographs (Pexels license) for treatments and packages, so a menu without
 * the spa's own photos still shows what each treatment looks like. Each photo was checked by eye
 * to show the treatment it is matched to.
 */
export const pexelsPhoto = (id: number, width = 800) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${width}`;

/** First match wins, so the specific treatments come before the general words ("back", "head"). */
const TREATMENT_PHOTOS: [RegExp, number][] = [
  [/couple|duo|partner/i, 19695952],
  [/thai/i, 6186750],
  [/hot\s*stone|stone/i, 36593691],
  [/deep\s*tissue|sports?\b|trigger/i, 5240678],
  [/swedish/i, 6629608],
  [/aroma|essential\s*oil/i, 19641816],
  [/foot|feet|reflex/i, 19695978],
  [/facial|face|skin|glow|clean\s*-?up|de-?tan/i, 37229301],
  [/scrub|polish|exfoli|wrap/i, 10976267],
  [/head|scalp|champi/i, 6629556],
  [/shoulder|neck|back/i, 6628613]
];

/** General massage photos for treatments that match nothing above, varied so a menu is not one photo. */
const MASSAGE_PHOTOS = [6560296, 6663378, 6629610, 6628649, 3230236];

/** Spa still-life photos for packages: candles, towels, oil burner, a treatment room and a bath. */
const PACKAGE_PHOTOS = [6186752, 1926811, 6186740, 7598363, 374148];
const TIER_PHOTOS: Record<string, number> = { silver: 6186752, gold: 1926811, platinum: 6186740 };

const pick = (list: number[], key: string) => {
  let hash = 0;
  for (const c of key) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return list[hash % list.length];
};

/** The Pexels photo id for a treatment, from its name; `key` keeps the general fallback stable. */
export function treatmentPhotoId(name: string, key = name) {
  return TREATMENT_PHOTOS.find(([re]) => re.test(name))?.[1] ?? pick(MASSAGE_PHOTOS, key);
}

/** The Pexels photo id for a package: by tier for Silver, Gold and Platinum, otherwise by its key. */
export function packagePhotoId(tier: string, key: string) {
  return TIER_PHOTOS[tier.trim().toLowerCase()] ?? pick(PACKAGE_PHOTOS, key);
}

/** "How does it work?" steps, in order: choose on a phone, pay by phone, book at the desk, relax. */
export const STEP_PHOTOS = [5938216, 4199524, 7755676, 3921392];

/** "Why buy a plan?" benefits, by the icon each card shows. */
export const BENEFIT_PHOTOS: Record<string, number> = {
  percent: 5872182, // a gift box with a sale tag
  tag: 5467102, // a gift box handed over
  pin: 7031713, // a spa lounge
  calendar: 16247538, // a phone showing a calendar
  leaf: 3865676, // lavender and massage oils
  count: 17514177 // a phone in hand
};
