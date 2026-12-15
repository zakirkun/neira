import { eq } from 'drizzle-orm';
import { loadRootEnv } from '@neira/common';
import { socialDb, socialDbPool } from './client';
import { curatedCollections, places } from './schema';

loadRootEnv();

const BANDA_NEIRA_PLACES = [
  {
    slug: 'fort-belgica-banda-neira',
    name: 'Fort Belgica',
    region: 'Banda Neira, Maluku',
    countryCode: 'ID',
    category: 'HERITAGE',
    description:
      'Iconic 17th-century pentagonal hilltop fortress overlooking Gunung Api Banda and the Spice Islands harbor.',
    latitude: -4.5245,
    longitude: 129.8999,
    isVerified: true,
    isFeatured: true,
  },
  {
    slug: 'gunung-api-banda',
    name: 'Gunung Api Banda',
    region: 'Banda Neira, Maluku',
    countryCode: 'ID',
    category: 'NATURE',
    description:
      'Dramatic volcanic cone rising straight from the turquoise Banda Sea with sunrise summit trails and lava-flow reef dives.',
    latitude: -4.5231,
    longitude: 129.8789,
    isVerified: true,
    isFeatured: true,
  },
  {
    slug: 'pulau-hatta-banda',
    name: 'Pulau Hatta',
    region: 'Kepulauan Banda, Maluku',
    countryCode: 'ID',
    category: 'ISLAND',
    description:
      'Crystal-clear coral walls, white sand coves, and tranquil island village stories named after Bung Hatta.',
    latitude: -4.5934,
    longitude: 130.0369,
    isVerified: true,
    isFeatured: true,
  },
  {
    slug: 'pulau-rhun-spice-island',
    name: 'Pulau Rhun',
    region: 'Kepulauan Banda, Maluku',
    countryCode: 'ID',
    category: 'ISLAND',
    description:
      'Historic nutmeg island traded for Manhattan in 1667—home to century-old spice groves and traditional kora-kora boats.',
    latitude: -4.5567,
    longitude: 129.6836,
    isVerified: true,
    isFeatured: true,
  },
  {
    slug: 'istana-mini-banda-neira',
    name: 'Istana Mini Banda Neira',
    region: 'Banda Neira, Maluku',
    countryCode: 'ID',
    category: 'HERITAGE',
    description:
      'Neoclassical colonial governor residence facing the harbor promenade and local nutmeg markets.',
    latitude: -4.5276,
    longitude: 129.8984,
    isVerified: true,
    isFeatured: false,
  },
  {
    slug: 'pelabuhan-banda-neira',
    name: 'Pelabuhan Banda Neira',
    region: 'Banda Neira, Maluku',
    countryCode: 'ID',
    category: 'HARBOR',
    description:
      'Bustling wooden pier where outrigger boats depart at dawn toward Lava Flow, Nailaka, and Ai.',
    latitude: -4.5284,
    longitude: 129.8977,
    isVerified: true,
    isFeatured: true,
  },
];

const CURATED_TRAILS = [
  {
    slug: 'banda-neira-golden-hour-trails',
    title: 'Banda Neira Golden Hour',
    subtitle: 'Volcanic silhouettes, Fort Belgica ramparts, and harbor sunsets across Maluku.',
    regionTag: 'Banda Neira',
    placeSlug: 'fort-belgica-banda-neira',
    isPublished: true,
    sortOrder: 1,
  },
  {
    slug: 'spice-islands-coral-dives',
    title: 'Spice Islands Reef & Lava Flow',
    subtitle: 'Underwater walls, sea fans, and crystalline drift dives around Gunung Api & Pulau Hatta.',
    regionTag: 'Kepulauan Banda',
    placeSlug: 'gunung-api-banda',
    isPublished: true,
    sortOrder: 2,
  },
  {
    slug: 'nutmeg-heritage-stories',
    title: 'Nutmeg & Heritage Stories',
    subtitle: 'Local spice growers, culinary traditions, and living history from Pulau Rhun to Neira.',
    regionTag: 'Maluku Tengah',
    placeSlug: 'pulau-rhun-spice-island',
    isPublished: true,
    sortOrder: 3,
  },
];

async function seedSocial(): Promise<void> {
  console.log('[core-social] Seeding Banda Neira curated places and collections...');

  const placeIdBySlug = new Map<string, string>();
  for (const place of BANDA_NEIRA_PLACES) {
    await socialDb
      .insert(places)
      .values({
        ...place,
        location: { x: place.longitude, y: place.latitude },
      })
      .onConflictDoNothing({ target: places.slug });

    const [row] = await socialDb
      .select({ id: places.id })
      .from(places)
      .where(eq(places.slug, place.slug))
      .limit(1);
    if (row) {
      placeIdBySlug.set(place.slug, row.id);
    }
  }

  for (const trail of CURATED_TRAILS) {
    await socialDb
      .insert(curatedCollections)
      .values({
        slug: trail.slug,
        title: trail.title,
        subtitle: trail.subtitle,
        regionTag: trail.regionTag,
        placeId: placeIdBySlug.get(trail.placeSlug) ?? null,
        isPublished: trail.isPublished,
        sortOrder: trail.sortOrder,
      })
      .onConflictDoNothing({ target: curatedCollections.slug });
  }

  console.log(
    `[core-social] Seeded ${placeIdBySlug.size} verified places and ${CURATED_TRAILS.length} curated story collections.`,
  );
}

seedSocial()
  .then(async () => {
    await socialDbPool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('[core-social] Seed failed:', err);
    await socialDbPool.end().catch(() => undefined);
    process.exit(1);
  });
