# Inventaire des ressources et licences — Welcome to benin (film institutionnel)

> Statut des droits : **à confirmer par le client** pour toutes les photos issues du site (colonne « Droits »).
> Aucune ressource Freepik / Pexels / Pixabay n'a pu être utilisée : ces sites bloquent l'accès automatisé depuis l'environnement de production (HTTP 403 / hôtes non autorisés). Les dossiers `freepik/` et `pexels/` sont prêts à recevoir des clips fournis par le client.

## Visuels
| Dossier | Contenu | Source | Droits |
|---|---|---|---|
| `website/photos/` | 68 photos (Ganvié, Grand-Popo, Ouidah, Cotonou, Abomey, Atacora, Vodun Days…) | https://welcometobenin.com/images/… (téléchargées le 1/12/2026) | À confirmer (auteurs/crédits non indiqués sur le site, sauf mentions visibles) |
| `website/video/` | Vidéo hero du site (paysage 1920×1080, portrait 720×1280, 32 s) | https://welcometobenin.com/video/hero/ | À confirmer |
| `screenshots/` | Captures d'écran réelles (mobile 390 px ×3, bureau 1440 px ×2) prises le 1/12/2026 | https://welcometobenin.com | Site du client |
| `logos/wtb_weblogo.png` | Logo de la plateforme (« W » doré + serpent + benin.com) | site, en-tête | Client |
| `logos/FR_BENIN_Logo_AvecIllu_RVB.png` | Logo « Bénin — Un monde de splendeurs » | site, pied de page | **Non utilisé dans le film** (marque de destination : accord requis) |
| `benin-authentic/` | Prévu pour des images tournées / fournies par le client | — | — |
| `freepik/`, `pexels/` | Vides (accès impossible) | — | — |

## Vidéos Freepik (ajout du 2 décembre 2026, via le connecteur Magnific)
Toutes sont des vidéos **« free »** (non premium, non générées par IA), téléchargées en 4K (3840×2160) depuis Freepik, puis découpées (≈ 5 s) et recadrées : `public/assets/freepik/<nom>-v.mp4` (1080×1920) et `-h.mp4` (1920×1080). Les fichiers 4K d'origine ne sont pas dans le dépôt.

| Fichier | Titre Freepik | Identifiant Freepik | Usage dans le film |
|---|---|---|---|
| `hotel-receptionist` | Receptionist helping a guest check in | 2823183 | « Un hôtel qui accueille » |
| `chef-kitchen` | Cook working in the kitchen | 2933317 | « Un restaurant qui fait découvrir ses saveurs » |
| `chauffeur-hands` | Man holding steering wheel | 2763414 | « Un chauffeur qui facilite le voyage » |
| `traveler-phone` | African american using her smartphone in street | 1943100 | Fond de « Et si votre établissement… » |
| `manager-restaurant` | African American female restaurant manager in the kitchen, looking at camera, smiling | 1923827 | Montage « mérite d'être découvert » |
| `owner-cafe` | Young african american female barista posing for the camera… | 475371 | Montage « mérite d'être découvert » |
| `couple-smile` | African american young happy man and woman travellers at bus stop watching a map and looking at camera | 475505 | Film « court métrage » : couple de voyageurs |
| `couple-plan` | … travellers at bus stop talking and using smartphone to plan a route | 475504 | Film « court métrage » : « Et si votre établissement… » |
| `couple-walk` | African American young couple of tourists walking with map and looking for right route in bus station | 475467 | Film « court métrage » : « Un guide… » |
| `owner-portrait` | Portrait of young woman working in a warehouse strore room 4k | 1899026 | Réservé (non utilisé dans le montage final) |

**Licence : à vérifier avant diffusion.** Les ressources Freepik « free » imposent en général de **citer Freepik / l'auteur** (par exemple dans la description de la publication : « Vidéos : Freepik »). Sans mention, un abonnement Freepik Premium est nécessaire. Les lieux et personnes de ces clips ne sont **pas** présentés comme situés au Bénin ni comme des partenaires.

## Audio
| Fichier | Origine | Licence |
|---|---|---|
| `voiceover/voiceover-nafi.mp3` | ElevenLabs (modèle eleven_v4, voix « Nafi », 1 prise, 972 crédits) | Selon les conditions du compte ElevenLabs du client (usage commercial à vérifier selon le plan) |
| `voiceover/words.json` | Transcription ElevenLabs Scribe (timings mot à mot) | — |
| `music/score.wav` | **Musique originale synthétisée par code** (`scripts/make_music.py`) : piano, cordes, percussions | Création originale, libre de droits |
| `sound-effects/sfx.wav` | Effets synthétisés (`scripts/make_music.py`) | Création originale, libre de droits |

## Polices
Petrona et Sora (SIL Open Font License), via `@fontsource`.

## Attention sur les images affichées
- Les fiches MojoCars et Wonder Tours and Services apparaissent dans les captures du site : **vérifier leur accord** avant diffusion publique.
- Aucune personne n'est présentée comme partenaire référencé. Les plans « métiers » (hôtel, restaurant, guide, transport) sont des illustrations tirées du site.
