// Inventaire central des ressources (chemins relatifs à /public).
// orient : p = portrait, l = paysage. Toutes les images « lieux » proviennent du site officiel
// welcometobenin.com (droits à confirmer par le client) — voir public/assets/INVENTAIRE.md
const ph = (f: string) => `assets/website/photos/${f}`;
const sh = (f: string) => `assets/screenshots/${f}`;

export const PHOTO = {
  ganvieStilt: { src: ph('ganvie-stilt-village.jpg'), orient: 'p' as const, place: 'GANVIÉ', w: 1284, h: 1685 },
  ganvieMarket: { src: ph('ganvie-floating-market.jpg'), orient: 'p' as const, place: 'GANVIÉ', w: 1080, h: 1350 },
  bouche: { src: ph('bouche_du_roy_refine-2.jpeg'), orient: 'l' as const, place: 'BOUCHE DU ROY', w: 3168, h: 1344 },
  grandPopoSunset: { src: ph('grand-popo-sunset-beach.jpg'), orient: 'p' as const, place: 'GRAND-POPO', w: 1013, h: 1273 },
  grandPopoPalms: { src: ph('grand-popo-mangroves.jpg'), orient: 'l' as const, place: 'GRAND-POPO', w: 1026, h: 770 },
  pool: { src: ph('hebergement-sunset-pool.jpg'), orient: 'l' as const, w: 2400, h: 1603 },
  streetFood: { src: ph('grilled-meat-street-food.jpg'), orient: 'p' as const, w: 2400, h: 3600 },
  fort: { src: ph('ouidah-fort-portugais.jpg'), orient: 'l' as const, place: 'OUIDAH', w: 960, h: 720 },
  palace: { src: ph('abomey-royal-palace.jpg'), orient: 'l' as const, place: 'ABOMEY', w: 1536, h: 1024 },
  cars: { src: ph('cars-lineup-cotonou.jpg'), orient: 'p' as const, place: 'COTONOU', w: 2400, h: 3600 },
  corniche: { src: ph('cotonou-corniche.jpeg'), orient: 'l' as const, place: 'COTONOU', w: 3168, h: 1344 },
  vodunDancers: { src: ph('vodun-days-dancers-white.jpg'), orient: 'l' as const, place: 'OUIDAH', w: 2048, h: 1366 },
  vodunAerial: { src: ph('vodun-days-site-aerial.jpg'), orient: 'l' as const, place: 'OUIDAH', w: 2400, h: 1119 },
  vodunActivities: { src: ph('vodun-days-activities.jpg'), orient: 'l' as const, place: 'OUIDAH', w: 2400, h: 1600 },
  jazz: { src: ph('ouidah-jazz-2026-live-band.jpg'), orient: 'l' as const, w: 1536, h: 1025 },
  marketAbomey: { src: ph('abomey-marche-houndjro.jpg'), orient: 'l' as const, place: 'ABOMEY', w: 1520, h: 854 },
  somba: { src: ph('atacora-tata-somba-valley.jpg'), orient: 'l' as const, place: 'ATACORA', w: 2400, h: 1340 },
  waterfall: { src: ph('atacora-tanougou-waterfall.jpg'), orient: 'l' as const, place: 'ATACORA', w: 960, h: 540 },
  portAerial: { src: ph('port-autonome-cotonou-aerial.jpg'), orient: 'l' as const, place: 'COTONOU', w: 2400, h: 1512 },
  marketGanhi: { src: ph('cotonou-marche-ganhi.jpg'), orient: 'p' as const, place: 'COTONOU', w: 1284, h: 1697 },
  pottery: { src: ph('adjarra-poterie.jpg'), orient: 'p' as const, place: 'ADJARRA', w: 1707, h: 2560 },
  pythonTemple: { src: ph('ouidah-temple-pythons-facade.jpg'), orient: 'p' as const, place: 'OUIDAH', w: 1284, h: 1690 },
  vodunProcession: { src: ph('vodun-days-procession.jpg'), orient: 'p' as const, w: 1440, h: 1920 },
  loversCanal: { src: ph('lovers-canal-good.jpeg'), orient: 'l' as const, w: 2528, h: 1684 },
  gaaniDancers: { src: ph('gaani-bariba-dancers-dust.jpg'), orient: 'p' as const, w: 2400, h: 3600 },
  mural: { src: ph('cotonou-street-art-mural.jpg'), orient: 'l' as const, place: 'COTONOU', w: 1440, h: 963 },
} as const;

// Vidéos Freepik (licence « free », 4K d'origine, recadrées en 1080×1920 et 1920×1080 : voir public/assets/INVENTAIRE.md)
const fp = (n: string) => ({ v: `assets/freepik/${n}-v.mp4`, h: `assets/freepik/${n}-h.mp4` });
export const CLIP = {
  hotel: fp('hotel-receptionist'), chef: fp('chef-kitchen'), chauffeur: fp('chauffeur-hands'), manager: fp('manager-restaurant'),
  couple: fp('couple-smile'), couplePlan: fp('couple-plan'), coupleWalk: fp('couple-walk'),
  cafe: fp('owner-cafe'), portrait: fp('owner-portrait'), traveler: fp('traveler-phone'),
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
  transport0: sh('m-transport-0.jpg'), transport1: sh('m-transport-1.jpg'),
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
