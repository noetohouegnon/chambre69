// Inventaire central des ressources (chemins relatifs à /public).
// orient : p = portrait, l = paysage. Toutes les images « lieux » proviennent du site officiel
// welcometobenin.com (droits à confirmer par le client) — voir public/assets/INVENTAIRE.md
const ph = (f: string) => `assets/website/photos/${f}`;
const sh = (f: string) => `assets/screenshots/${f}`;

export const PHOTO = {
  ganvieStilt: { src: ph('ganvie-stilt-village.jpg'), orient: 'p' as const, place: 'GANVIÉ' },
  ganvieMarket: { src: ph('ganvie-floating-market.jpg'), orient: 'p' as const, place: 'GANVIÉ' },
  bouche: { src: ph('bouche_du_roy_refine-2.jpeg'), orient: 'l' as const, place: 'BOUCHE DU ROY' },
  grandPopoSunset: { src: ph('grand-popo-sunset-beach.jpg'), orient: 'p' as const, place: 'GRAND-POPO' },
  grandPopoPalms: { src: ph('grand-popo-mangroves.jpg'), orient: 'l' as const, place: 'GRAND-POPO' },
  pool: { src: ph('hebergement-sunset-pool.jpg'), orient: 'l' as const },
  streetFood: { src: ph('grilled-meat-street-food.jpg'), orient: 'p' as const },
  fort: { src: ph('ouidah-fort-portugais.jpg'), orient: 'l' as const, place: 'OUIDAH' },
  palace: { src: ph('abomey-royal-palace.jpg'), orient: 'l' as const, place: 'ABOMEY' },
  cars: { src: ph('cars-lineup-cotonou.jpg'), orient: 'p' as const, place: 'COTONOU' },
  corniche: { src: ph('cotonou-corniche.jpeg'), orient: 'l' as const, place: 'COTONOU' },
  vodunDancers: { src: ph('vodun-days-dancers-white.jpg'), orient: 'l' as const, place: 'OUIDAH' },
  vodunAerial: { src: ph('vodun-days-site-aerial.jpg'), orient: 'l' as const, place: 'OUIDAH' },
  vodunActivities: { src: ph('vodun-days-activities.jpg'), orient: 'l' as const, place: 'OUIDAH' },
  jazz: { src: ph('ouidah-jazz-2026-live-band.jpg'), orient: 'l' as const },
  marketAbomey: { src: ph('abomey-marche-houndjro.jpg'), orient: 'l' as const, place: 'ABOMEY' },
  somba: { src: ph('atacora-tata-somba-valley.jpg'), orient: 'l' as const, place: 'ATACORA' },
  waterfall: { src: ph('atacora-tanougou-waterfall.jpg'), orient: 'l' as const, place: 'ATACORA' },
  portAerial: { src: ph('port-autonome-cotonou-aerial.jpg'), orient: 'l' as const, place: 'COTONOU' },
  marketGanhi: { src: ph('cotonou-marche-ganhi.jpg'), orient: 'p' as const, place: 'COTONOU' },
  pottery: { src: ph('adjarra-poterie.jpg'), orient: 'p' as const, place: 'ADJARRA' },
  mural: { src: ph('cotonou-street-art-mural.jpg'), orient: 'l' as const, place: 'COTONOU' },
} as const;

export const VIDEO = {
  heroLandscape: 'assets/website/video/hero-landscape.mp4', // 1920×1080, 32 s
  heroPortrait: 'assets/website/video/hero-portrait.mp4',   // 720×1280, 32 s
} as const;

// Captures d'écran RÉELLES du site (mobile 390 px ×3) — aucune interface inventée.
export const SCREEN = {
  home0: sh('m-home-0.jpg'), home3: sh('m-home-3.jpg'), home4: sh('m-home-4.jpg'), home6: sh('m-home-6.jpg'),
  fiche0: sh('m-mojocars-0.jpg'), fiche1: sh('m-mojocars-1.jpg'),
  tarifs0: sh('m-tarifs-0.jpg'), tarifs1: sh('m-tarifs-1.jpg'), tarifs2: sh('m-tarifs-2.jpg'),
  referencer0: sh('m-referencer-0.jpg'),
  // bureau (format 16:9)
  dHome0: sh('d-home-0.jpg'), dFiche0: sh('d-mojocars-0.jpg'), dTarifs0: sh('d-tarifs-0.jpg'), dTarifs1: sh('d-tarifs-1.jpg'),
} as const;

export const LOGO = 'assets/logos/wtb_weblogo.png';
export const NOISE = 'assets/images/noise.png';
export const AUDIO = {
  voice: 'assets/voiceover/voiceover-nafi.mp3',
  music: 'assets/music/score.wav',
  sfx: 'assets/sound-effects/sfx.wav',
} as const;
