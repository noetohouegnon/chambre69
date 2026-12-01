// Palette : proposition du brief, calée sur l'or réel du site (#B19760).
export const COLORS = {
  noir: '#171411',
  brun: '#38271F',
  creme: '#F5F0E6',
  or: '#C49A45',       // reflets lumineux
  orSite: '#B19760',   // or du logo / du site welcometobenin.com
  nuit: '#09111A',     // fond du site
} as const;

export const FONTS = {
  serif: '"Petrona", "Times New Roman", serif',
  sans: '"Sora", "Inter", system-ui, sans-serif',
} as const;

export const BRAND = {
  name: 'Welcome to benin',           // orthographe exacte
  nameCaps: 'WELCOME TO BENIN',
  url: 'welcometobenin.com',
  slogan: 'L’annuaire qui fait la différence.',
  accroche: 'Bienvenue au Bénin.',
  signature: 'Un monde de splendeurs.',
} as const;
