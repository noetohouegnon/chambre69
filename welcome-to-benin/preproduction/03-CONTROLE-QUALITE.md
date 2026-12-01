# Contrôle qualité — livraison du 1er décembre 2026

## Décisions prises (feu vert du client, sans réponse point par point)
| Question | Décision |
|---|---|
| Durée | Script resserré (131 mots au lieu de 184) : voix 64,4 s, film **75,0 s** |
| « Gratuit » | « gratuitement » dit à la voix ; **« OFFRE DE LANCEMENT »** affiché à l'écran (le site précise « 0 FCFA pendant la phase de lancement ») |
| Logo | Logo doré de la plateforme uniquement. Le logo multicolore « Un monde de splendeurs » n'est **pas** utilisé (accord requis) |
| Images du Bénin | Photos et vidéo hero du site officiel (Ganvié, Grand-Popo, Bouche du Roy, Ouidah, Cotonou, Abomey, Atacora) |
| Freepik / Pexels / Pixabay | **Non utilisés** : accès impossible depuis l'environnement (403 / hôtes bloqués) |
| Musique | **Originale, synthétisée par code** (aucun générateur musical disponible) |
| Voix | ElevenLabs, voix « Nafi ». Prononciation demandée : « Welcome to **Bénine** » (texte envoyé au moteur de voix ; l'écran garde l'orthographe « Welcome to benin »). 2 prises au total (972 + 974 crédits) ; la 2e, plus lente de 1,2 s, est accélérée de 1,9 % pour garder le calage. Ancienne prise conservée dans `public/assets/voiceover/voiceover-nafi-v1.mp3` |
| Textes à l'écran (9:16) | Descendus dans la moitié basse. Les bulles « Badge Vérifié » et « Contact direct » sont placées sous le téléphone et ne recouvrent plus aucun texte des captures |

## Mesures effectuées sur les fichiers finaux
| Contrôle | Vertical | Horizontal |
|---|---|---|
| Résolution / format | 1080×1920, H.264 High, yuv420p BT.709 | 1920×1080, idem |
| Fréquence / durée | 30 fps, 75,000 s | 30 fps, 75,000 s |
| Audio | AAC-LC 48 kHz stéréo | idem |
| Sonie intégrée | −16,0 LUFS | −16,0 LUFS |
| Crête vraie | −1,5 dBFS | −1,5 dBFS |
| Poids | ≈ 73 Mo | ≈ 69 Mo |
| Synchronisation voix | début à 2,04 s (cible 2,0 s), vérifié par corrélation | idem |
| Image | contrôlée seconde par seconde (planches de contact), textes lisibles, pas de trou | idem |
| Orthographe « Welcome to benin » | conforme (à l'écran et dans le SRT) | conforme |
| Prévisualisation navigateur | testée (lecture, pause, début, progression, scènes, format) | — |

## Ce que je n'ai PAS pu vérifier
- **L'écoute.** Je ne peux pas entendre l'audio, donc la prononciation « Bénine » n'est pas vérifiée à l'oreille (la transcription automatique rend bien « Bénine »). La musique et l'équilibre voix/musique (≈ 11 dB d'écart calculé) sont mesurés, pas écoutés. À écouter avant diffusion.
- **La lecture sur de vrais smartphones** et les réglages propres à Instagram / TikTok / Facebook.
- **Le fonctionnement du CTA** : l'URL `welcometobenin.com` répond, mais la page `/fr/espace-professionnel/inscription` n'a pas été lue et aucun compte n'a été créé.
- **Les droits** des photos, de la vidéo hero et des fiches (MojoCars, Wonder Tours) affichées.

## Écarts avec le brief (à connaître)
1. **Pas de portraits de professionnels** (hôtelier, restaurateur, guide, chauffeur, personne fière de son activité) : aucune source de stock accessible. Les scènes 2 et 5 illustrent les métiers avec des images de lieux et de produits du site. Pour les remplacer par de vrais portraits, déposer les clips fournis et les déclarer dans `src/config/assets.ts`.
2. **Pas de plan « salle de sport / bien-être »** ni de réceptionniste.
3. **Scène 3** : le « voyageur au téléphone » est remplacé par une interface de recherche générique (sans marque), car aucun plan de voyageur n'était disponible.
4. **CTA** : le parcours réel du site est affiché (« Espace professionnel → Référencer mon établissement gratuitement »), et non « Espace professionnel → Référencer mon établissement » seul.
5. Les captures montrent des fiches réelles (MojoCars, Wonder Tours and Services) : confirmer leur accord.
6. Remotion demande une licence commerciale pour certaines entreprises (voir https://www.remotion.pro).
