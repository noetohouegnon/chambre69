# Welcome to benin — film publicitaire institutionnel (≈ 61 s)

Film réalisé avec **Remotion + React + TypeScript + FFmpeg**. Deux formats : **9:16 (1080×1920)** et **16:9 (1920×1080)**, 30 fps, H.264 + AAC. Le 16:9 est une **recomposition** (mise en page propre à chaque format), pas un recadrage.

## Livrables
| Fichier | Rôle |
|---|---|
| `out/welcome-to-benin-vertical.mp4` | Instagram / TikTok / Facebook (1080×1920) |
| `out/welcome-to-benin-horizontal.mp4` | Événements, présentations (1920×1080) |
| `out/welcome-to-benin-subtitles.srt` | Sous-titres français calés sur la voix |
| `public/assets/INVENTAIRE.md` | Sources, droits et réserves de chaque ressource |
| `preproduction/` | Audit, storyboard, liste de plans |

## Reproduire les exports
```bash
npm install
python3 scripts/build_voice.py           # remonte la voix (phrases retirées, pauses) et produit src/config/cues.json (tous les repères du film)
python3 scripts/make_music.py            # (re)génère musique + effets originaux (numpy/scipy requis : pip install numpy scipy)
python3 scripts/make_srt.py              # sous-titres
npm run render:vertical                   # -> out/welcome-to-benin-vertical.mp4
npm run render:horizontal                 # -> out/welcome-to-benin-horizontal.mp4
```
Le rendu utilise le Chromium pré-installé (voir `remotion.config.ts` : adaptez `setBrowserExecutable` ou supprimez-le pour laisser Remotion télécharger le sien). Les scripts `render:*` produisent un fichier brut ; `scripts/master.sh brut.mp4 final.mp4` applique la normalisation sonore (−16 LUFS).

## Version « court métrage » (style B)
```bash
npm run render:film-vertical      # puis scripts/master.sh out/film-vertical-raw.mp4 out/welcome-to-benin-film-vertical.mp4
npm run render:film-horizontal    # puis scripts/master.sh … 20 (CRF 20 pour rester sous 100 Mo)
```

## Prévisualisation navigateur (outil de production)
```bash
npx esbuild src/preview/main.tsx --bundle --outfile=preview/bundle.js --jsx=automatic --loader:.woff2=file
node scripts/serve-preview.mjs           # http://localhost:3069
```
Lecture, pause, reprise, retour au début, barre de progression, navigation entre scènes, bascule 9:16 / 16:9. Remotion Studio est aussi disponible : `npm run studio`.

## Architecture
```
src/config/      timeline (durées/scènes), copy (textes), brand (couleurs/polices), assets (ressources), audio (volumes)
src/scenes/      Scene1…Scene5 (une scène du storyboard chacune)
src/components/  Shot (plans + étalonnage), Text, Phone, Brand, Cinema (grain/vignette)
src/audio/       piste son (voix, musique avec volumes, effets)
public/assets/   images, vidéos, logos, captures, voix, musique, effets
```
Pour remplacer un plan (par exemple par un vrai portrait de professionnel) : déposez le fichier dans `public/assets/…`, déclarez-le dans `src/config/assets.ts`, puis changez la référence dans la scène concernée.
