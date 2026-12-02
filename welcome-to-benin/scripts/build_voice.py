#!/usr/bin/env python3
"""Remonte la voix off phrase par phrase : retire les phrases superflues, resserre les pauses,
accélère très légèrement, et produit le plan de calage (cues.json) utilisé par les scènes.

Entrées  : public/assets/voiceover/spliced.wav (prise n°2 + phrase de l'adresse), words-raw.json, splice.json
Sorties  : public/assets/voiceover/voiceover-nafi.mp3, words.json (sous-titres), src/config/cues.json
"""
import json, subprocess, wave, numpy as np

D = 'public/assets/voiceover/'
SR = 44100
TEMPO = 1.05          # vitesse finale (hauteur inchangée)
LEAD = 1.0            # silence musical avant la voix (s, temps du film)
TAIL = 5.0            # temps d'écran final après le dernier mot (s)

with wave.open(D + 'spliced.wav') as w:
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768
raw = json.load(open(D + 'words-raw.json'))['words']
sp = json.load(open(D + 'splice.json'))
delta = sp['delta']

# mots de la prise assemblée (temps non accélérés)
words = [dict(w) for w in raw if w['end'] <= sp['cut_a'] + 0.05]
toks = ['Faites-vous', 'référencer', 'gratuitement', 'sur', 'welcometobenin.com.']
tot = sum(len(t) for t in toks); t = sp['insert_start']
for tk in toks:
    d = sp['seg_len'] * len(tk) / tot
    words.append({'text': tk, 'type': 'word', 'start': t, 'end': t + d}); t += d
words += [dict(w, start=w['start'] + delta, end=w['end'] + delta) for w in raw if w['start'] >= 58.4]

# phrases (id, premier mot, nombre de mots à partir du 1er mot suivant la phrase précédente) — détection par texte
SENT = [
    ('s_benin',   'Le Bénin… Une terre de richesses, de rencontres et d’opportunités.', 10, 0.40),
    ('s_voyage',  'Derrière chaque voyage, il y a une expérience.',                      8, None),   # RETIRÉE
    ('s_hotel',   'Un hôtel qui accueille.',                                             4, 0.16),
    ('s_resto',   'Un restaurant qui fait découvrir ses saveurs.',                       7, 0.16),
    ('s_guide',   'Un guide qui transmet son histoire.',                                 6, 0.16),
    ('s_chauffeur', 'Un chauffeur qui facilite le voyage.',                              6, 0.40),
    ('s_visible', 'Mais pour être découvert, encore faut-il être visible.',              8, 0.18),
    ('s_etsi',    'Et si votre établissement pouvait être plus facilement découvert ?',  10, 0.40),
    ('s_decouvrez', 'Découvrez Welcome to Bénine.',                                      4, 0.18),
    ('s_magazine', 'Le magazine-pays et l’annuaire marchand du Bénin.',                  7, 0.20),
    ('s_categories', 'Hébergement, transport, restauration, loisirs, bien-être…',        5, 0.12),
    ('s_place',   'Votre activité a sa place.',                                          5, 0.20),
    ('s_rejoignez', 'Rejoignez l’annuaire, et faites-vous référencer gratuitement, après vérification de votre établissement.', 11, 0.18),
    ('s_publics', 'Voyageurs, diaspora, investisseurs… faites découvrir votre savoir-faire à ceux qui préparent leur venue au Bénin.', 15, 0.25),
    ('s_merite',  'Votre établissement mérite d’être découvert.',                        5, 0.14),
    ('s_url',     'Faites-vous référencer gratuitement sur welcometobenin.com.',         5, 0.35),
    ('s_welcome', 'Welcome to Bénine.',                                                  3, 0.10),
    ('s_slogan',  'L’annuaire qui fait la différence.',                                  5, 0.28),
    ('s_bienvenue', 'Bienvenue au Bénin. Un monde de splendeurs.',                       7, None),
]
REMOVED = {'s_voyage', 's_visible', 's_bienvenue'}

# découpe des mots par phrase
i = 0; groups = []
for sid, text, n, gap in SENT:
    groups.append((sid, text, words[i:i + n], gap)); i += n
assert i == len(words), (i, len(words))

env = np.convolve(x ** 2, np.ones(int(0.01 * SR)) / int(0.01 * SR), 'same')
def quiet(a, b):
    a, b = int(max(0, a) * SR), int(min(len(x) / SR, b) * SR)
    return (a + int(np.argmin(env[a:b]))) / SR if b > a else a / SR

out = [np.zeros(int(0.04 * SR))]; cur = 0.0; cues = []; new_words = []
kept = [g for g in groups if g[0] not in REMOVED]
for k, (sid, text, ws, gap) in enumerate(groups):
    if sid in REMOVED:
        continue
    gi = groups.index((sid, text, ws, gap))
    prev_end = groups[gi - 1][2][-1]['end'] if gi > 0 else 0.0
    nxt_start = groups[gi + 1][2][0]['start'] if gi + 1 < len(groups) else len(x) / SR
    a = 0.0 if gi == 0 else quiet(prev_end - 0.05, ws[0]['start'] + 0.01)
    b = len(x) / SR if gi + 1 == len(groups) else quiet(ws[-1]['end'] - 0.03, nxt_start + 0.01)
    seg = x[int(a * SR):int(b * SR)]
    idx = np.where(np.abs(seg) > 0.012)[0]
    s0 = max(0, idx[0] - int(0.04 * SR)); s1 = min(len(seg), idx[-1] + int(0.07 * SR))
    seg = seg[s0:s1].copy()
    f = int(0.012 * SR); seg[:f] *= np.linspace(0, 1, f); seg[-f:] *= np.linspace(1, 0, f)
    start_t = cur + 0.04  # position du 1er échantillon utile dans la prise assemblée
    off = (a + s0 / SR)   # temps source du début du segment
    for w in ws:
        new_words.append({'text': w['text'], 'type': 'word', 'start': cur + (w['start'] - off), 'end': cur + (w['end'] - off)})
    out.append(seg); cues.append({'id': sid, 'text': text, 'start': cur + (ws[0]['start'] - off), 'end': cur + (ws[-1]['end'] - off)})
    cur += len(seg) / SR
    nxt = [g for g in kept if kept.index(g) == kept.index(groups[gi]) + 1]
    if gap is not None and nxt:
        g2 = gap * 0.85; out.append(np.zeros(int(g2 * SR))); cur += g2
cur_total = cur
y = np.concatenate(out)
with wave.open(D + 'assembled.wav', 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes())
subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', D + 'assembled.wav', '-af', f'atempo={TEMPO}', '-c:a', 'libmp3lame', '-q:a', '2', D + 'voiceover-nafi.mp3'], check=True)

for c in cues:
    c['start'] = round(c['start'] / TEMPO, 3); c['end'] = round(c['end'] / TEMPO, 3)
for w in new_words:
    w['start'] = round(w['start'] / TEMPO, 3); w['end'] = round(w['end'] / TEMPO, 3)
voice_len = len(y) / SR / TEMPO
json.dump({'words': new_words}, open(D + 'words.json', 'w'), ensure_ascii=False)
import re
norm = lambda s: re.sub(r'[^a-zàâçéèêëîïôûùüÿœ0-9-]', '', s.lower())
wlist = [{'t': norm(w['text']), 's': w['start'], 'e': w['end']} for w in new_words]
json.dump({'lead': LEAD, 'tail': TAIL, 'voiceLength': round(voice_len, 3), 'total': round(LEAD + voice_len + TAIL, 2), 'cues': cues, 'words': wlist},
          open('src/config/cues.json', 'w'), ensure_ascii=False, indent=1)
print('voix', round(voice_len, 2), 's ; film', round(LEAD + voice_len + TAIL, 2), 's')
for c in cues:
    print(f"{c['id']:14s} {c['start']:6.2f} → {c['end']:6.2f}")
