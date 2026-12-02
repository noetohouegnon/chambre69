#!/usr/bin/env python3
"""Synthèse de la musique originale et des effets sonores de « Welcome to benin ».

Aucun échantillon externe : tout est généré ici (numpy/scipy), donc libre de droits.
Sorties : public/assets/music/score.wav, public/assets/sound-effects/sfx.wav
"""
import numpy as np
from scipy.io import wavfile
from scipy.signal import fftconvolve, butter, sosfilt

SR = 44100
import json as _json
_cues = _json.load(open('src/config/cues.json'))
LEAD = _cues['lead']
DUR = float(_cues['total'])
def cue_start(i): return next(c['start'] for c in _cues['cues'] if c['id'] == i) + LEAD
def cue_end(i): return next(c['end'] for c in _cues['cues'] if c['id'] == i) + LEAD
def word_t(txt, nth=0): return [w['s'] for w in _cues['words'] if w['t'] == txt][nth] + LEAD
T_S2, T_S3, T_S4, T_S5 = cue_start('s_hotel'), cue_start('s_etsi'), cue_start('s_decouvrez'), cue_start('s_merite')
T_URL, T_WEL, T_SLO, T_BIEN = cue_start('s_url'), cue_start('s_welcome'), cue_start('s_slogan'), cue_start('s_bienvenue')
T_VOICE_END = LEAD + _cues['voiceLength']
N = int(SR * DUR)
BPM = 84.0
BEAT = 60.0 / BPM
BAR = 4 * BEAT
rng = np.random.default_rng(69)


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def lp(x, f, order=2):
    return sosfilt(butter(order, f, btype="low", fs=SR, output="sos"), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, btype="high", fs=SR, output="sos"), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], btype="band", fs=SR, output="sos"), x)


def add(buf, sig, t0, gain=1.0, pan=0.0):
    i = int(t0 * SR)
    if i >= N or i + len(sig) <= 0:
        return
    s = sig[: max(0, N - i)]
    l = gain * np.cos((pan + 1) * np.pi / 4)
    r = gain * np.sin((pan + 1) * np.pi / 4)
    buf[i:i + len(s), 0] += s * l
    buf[i:i + len(s), 1] += s * r


def piano(midi, dur=3.0, vel=0.6):
    t = np.arange(int(SR * dur)) / SR
    f = hz(midi)
    sig = np.zeros_like(t)
    for k, a in enumerate([1.0, 0.55, 0.32, 0.2, 0.12, 0.07, 0.04], start=1):
        fk = f * k * (1 + 0.0004 * k * k)
        decay = 1.6 + 2.2 / k
        sig += a * np.sin(2 * np.pi * fk * t) * np.exp(-t * (decay / (1 + midi / 90)))
    env = np.minimum(1, t / 0.004)
    hammer = lp(rng.standard_normal(len(t)), 3000) * np.exp(-t * 90) * 0.15
    return (sig * env + hammer) * vel


def string_pad(midis, dur, vel=0.3, attack=1.2, release=1.4, bright=0.6):
    n = int(SR * (dur + release))
    t = np.arange(n) / SR
    sig = np.zeros(n)
    for m in midis:
        for det in (-0.07, 0.0, 0.07):
            f = hz(m) * 2 ** (det / 12)
            ph = rng.uniform(0, 2 * np.pi)
            vib = 1 + 0.0035 * np.sin(2 * np.pi * 5.2 * t + ph)
            for k in range(1, 9):
                sig += (bright ** (k - 1)) / k * np.sin(2 * np.pi * f * k * t * vib + ph * k)
    a = np.minimum(1, t / attack) ** 1.5
    r = np.where(t > dur, np.exp(-(t - dur) * 4.0 / release), 1.0)
    sig = lp(sig, 3800) * a * r
    return sig / (len(midis) * 3) * vel


def pluck_string(midi, dur=0.5, vel=0.3):
    # cordes pincées / staccato
    n = int(SR * dur)
    t = np.arange(n) / SR
    f = hz(midi)
    sig = sum((0.7 ** (k - 1)) / k * np.sin(2 * np.pi * f * k * t) for k in range(1, 8))
    return lp(sig, 4200) * np.exp(-t * 7) * np.minimum(1, t / 0.006) * vel


def sub(midi, dur, vel=0.5):
    t = np.arange(int(SR * dur)) / SR
    f = hz(midi)
    env = np.minimum(1, t / 0.02) * np.exp(-t * 1.6)
    return (np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * 2 * f * t)) * env * vel


def djembe_bass(vel=0.7):
    t = np.arange(int(SR * 0.5)) / SR
    f = 55 + 70 * np.exp(-t * 28)
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)
    sig += lp(rng.standard_normal(len(t)), 600) * np.exp(-t * 40) * 0.5
    return sig * vel


def djembe_tone(vel=0.5, pitch=210):
    t = np.arange(int(SR * 0.28)) / SR
    f = pitch + 40 * np.exp(-t * 40)
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 18) * 0.7
    sig += bp(rng.standard_normal(len(t)), 700, 2600) * np.exp(-t * 45) * 0.6
    return sig * vel


def djembe_slap(vel=0.4):
    t = np.arange(int(SR * 0.18)) / SR
    sig = bp(rng.standard_normal(len(t)), 1500, 6000) * np.exp(-t * 38)
    sig += np.sin(2 * np.pi * 380 * t) * np.exp(-t * 30) * 0.4
    return sig * vel


def shaker(vel=0.25):
    t = np.arange(int(SR * 0.09)) / SR
    return hp(rng.standard_normal(len(t)), 6500) * np.exp(-t * 55) * vel


def taiko(vel=0.9):
    t = np.arange(int(SR * 2.2)) / SR
    f = 48 + 60 * np.exp(-t * 14)
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.4)
    sig += lp(rng.standard_normal(len(t)), 900) * np.exp(-t * 18) * 0.5
    return sig * vel


def noise_sweep(dur, f0, f1, vel=0.3, rise=True):
    n = int(SR * dur)
    t = np.arange(n) / SR
    x = rng.standard_normal(n)
    out = np.zeros(n)
    steps = 40
    seg = n // steps
    for i in range(steps):
        fc = f0 * (f1 / f0) ** (i / (steps - 1))
        a, b = i * seg, (i + 1) * seg if i < steps - 1 else n
        out[a:b] = bp(x[a:b + 2000][: b - a + 2000], max(80, fc * 0.6), min(SR / 2 - 100, fc * 1.4))[: b - a]
    env = (t / dur) ** 2 if rise else (1 - t / dur) ** 1.5
    return out * env * vel


def reverb(sig2, decay=3.2, wet=0.35):
    n = int(SR * decay)
    t = np.arange(n) / SR
    ir = rng.standard_normal((n, 2)) * np.exp(-t * (6.5 / decay))[:, None]
    ir = lp(ir, 5200, 1)
    ir /= np.sqrt((ir ** 2).sum(0)) + 1e-9
    out = np.stack([fftconvolve(sig2[:, c], ir[:, c])[:N] for c in range(2)], axis=1)
    return sig2 * (1 - wet) + out * wet * 3.0


# ---------------------------------------------------------------------------
# Harmonie : Dm | Bb | F | C  (boucle) puis Bb | A | D (résolution)
CH = {
    "Dm": ([50, 57, 62, 65], [62, 65, 69, 74], 38),
    "Bb": ([46, 58, 62, 65], [58, 62, 65, 70], 34),
    "F": ([53, 57, 60, 65], [60, 65, 69, 72], 41),
    "C": ([48, 55, 60, 64], [60, 64, 67, 72], 36),
    "A": ([45, 57, 61, 64], [61, 64, 69, 73], 33),
    "D": ([50, 57, 62, 66], [62, 66, 69, 74], 38),
}
LOOP = ["Dm", "Bb", "F", "C"]
ENDING = ["Bb", "A", "D"]


def chord_at_bar(b):
    if b < 22:
        return LOOP[b % 4]
    k = b - 22
    return ENDING[min(k // 1 if k < 2 else 2, 2)] if k < 4 else "D"


piano_bus = np.zeros((N, 2))
pad_bus = np.zeros((N, 2))
perc_bus = np.zeros((N, 2))
bass_bus = np.zeros((N, 2))
air_bus = np.zeros((N, 2))

nbars = int(DUR / BAR) + 1
for b in range(nbars):
    t0 = b * BAR
    name = chord_at_bar(b)
    pad_notes, arp_notes, bass_note = CH[name]

    # ----- intensité par section (temps du film)
    if t0 < T_S2 - 3.0:
        lvl = 0
    elif t0 < T_S2:
        lvl = 1
    elif t0 < T_S3:
        lvl = 2
    elif t0 < T_S4:
        lvl = 1      # S3 : respiration
    elif t0 < T_S5:
        lvl = 3      # S4 : dynamique
    elif t0 < T_BIEN:
        lvl = 4      # S5 : montée
    else:
        lvl = 5      # résolution

    # Pad de cordes
    padv = [0.10, 0.16, 0.2, 0.15, 0.27, 0.3][lvl]
    add(pad_bus, string_pad(pad_notes, BAR, vel=padv, bright=0.55 + 0.05 * lvl), t0, 1.0, -0.1)
    add(pad_bus, string_pad([n + 12 for n in arp_notes[:3]], BAR, vel=padv * 0.5, bright=0.5), t0, 1.0, 0.25)

    # Piano : arpèges
    pv = [0.35, 0.5, 0.45, 0.35, 0.4, 0.5][lvl]
    if lvl == 0:
        pat = [(0, arp_notes[0])] if b % 2 == 0 else [(2, arp_notes[2])]
        pat = [(1 + 0.0, arp_notes[1]), (3, arp_notes[3])]
    elif lvl in (1,):
        pat = [(0, arp_notes[0]), (1, arp_notes[1]), (2, arp_notes[2]), (3, arp_notes[3])]
    else:
        pat = [(i * 0.5, arp_notes[[0, 1, 2, 3, 2, 1, 2, 3][i]]) for i in range(8)]
    for pos, n in pat:
        add(piano_bus, piano(n - (12 if lvl == 0 else 0), vel=pv * (1.0 if pos % 1 == 0 else 0.7)),
            t0 + pos * BEAT, 1.0, 0.1 + 0.2 * np.sin(pos))
    if lvl >= 4 or lvl == 5:
        add(piano_bus, piano(pad_notes[0] - 12 + 12, dur=4, vel=0.45), t0, 1.0, -0.2)

    # Basse
    if lvl >= 2:
        for pos in ([0, 2.5] if lvl == 2 else [0, 1.5, 2.5, 3.5] if lvl in (3, 4) else [0]):
            add(bass_bus, sub(bass_note + (12 if pos == 3.5 else 0), BEAT * 1.4, vel=0.45), t0 + pos * BEAT, 1.0, 0)

    # Percussions (djembé, shakers)
    if lvl == 2:
        add(perc_bus, djembe_bass(0.35), t0, 1.0, -0.2)
        add(perc_bus, djembe_bass(0.28), t0 + 2 * BEAT, 1.0, -0.2)
        for i in range(8):
            add(perc_bus, shaker(0.10 + 0.04 * (i % 2)), t0 + i * BEAT / 2, 1.0, 0.4)
    elif lvl in (3, 4):
        amp = 1.0 if lvl == 3 else 1.25
        # motif 16 pas : B . t . | t . B s | B . t . | t s B t
        pat16 = ["B", ".", "t", ".", "t", ".", "B", "s", "B", ".", "t", ".", "t", "s", "B", "t"]
        for i, c in enumerate(pat16):
            tt = t0 + i * BEAT / 4
            if c == "B":
                add(perc_bus, djembe_bass(0.55 * amp), tt, 1.0, -0.15)
            elif c == "t":
                add(perc_bus, djembe_tone(0.42 * amp, pitch=205 + 25 * (i % 3)), tt, 1.0, 0.2)
            elif c == "s":
                add(perc_bus, djembe_slap(0.38 * amp), tt, 1.0, 0.35)
        for i in range(16):
            add(perc_bus, shaker(0.13 + 0.05 * (i % 2 == 0)), t0 + i * BEAT / 4, 1.0, -0.4)
        if lvl == 4 and (b % 2 == 0):
            add(perc_bus, taiko(0.55), t0, 1.0, 0)
    elif lvl == 5 and t0 < T_BIEN + 1.0:
        add(perc_bus, taiko(0.9), t0, 1.0, 0)

    # Cordes staccato (S4)
    if lvl == 3:
        for i in range(8):
            add(pad_bus, pluck_string(arp_notes[[0, 2, 1, 3, 0, 2, 3, 1][i]] + 12, vel=0.11), t0 + i * BEAT / 2, 1.0, -0.3 + 0.08 * i)

# Vent / air d'ouverture (nature)
wind = lp(rng.standard_normal(N), 900, 2) * 0.05
wind *= np.clip(np.sin(np.linspace(0, 6, N)) * 0.5 + 0.7, 0, 1)
wenv = np.where(np.arange(N) / SR < T_S2, 1.0, np.clip(1 - (np.arange(N) / SR - T_S2) / 5, 0, 1))
air_bus[:, 0] += wind * wenv
air_bus[:, 1] += np.roll(wind, 3000) * wenv

# Reverb sur piano + pads
space = reverb(piano_bus * 1.0 + pad_bus * 0.8, decay=3.4, wet=0.38)
mix = space + perc_bus * 0.8 + bass_bus * 0.9 + air_bus

# Impact final : accord D majeur tenu, fondu de sortie
t = np.arange(N) / SR
mix *= np.clip(t / 1.6, 0, 1)[:, None] ** 1.5
mix *= np.clip((DUR - t) / 2.6, 0, 1)[:, None] ** 1.2

# Limiteur doux + normalisation (~ -17 LUFS pour un lit musical)
mix = np.tanh(mix * 1.3) / np.tanh(1.3)
peak = np.abs(mix).max()
mix = mix / peak * 0.85
wavfile.write("public/assets/music/score.wav", SR, (mix * 32767).astype(np.int16))

# ---------------------------------------------------------------------------
# EFFETS SONORES (timeline du film)
sfx = np.zeros((N, 2))


def whoosh(t0, dur=1.1, vel=0.35):
    add(sfx, noise_sweep(dur, 300, 6000, vel=vel, rise=True), t0 - dur, 1.0, -0.2)
    add(sfx, noise_sweep(0.9, 5000, 400, vel=vel * 0.6, rise=False), t0, 1.0, 0.2)


def chime(t0, midi=86, vel=0.3):
    n = int(SR * 4)
    t_ = np.arange(n) / SR
    s = sum(a * np.sin(2 * np.pi * hz(midi) * k * t_) * np.exp(-t_ * d)
            for k, a, d in [(1, 1, 1.1), (2.01, .45, 1.8), (3.97, .25, 2.6), (5.4, .12, 3.4)])
    add(sfx, s * vel, t0, 1.0, 0.1)


# transitions de scène
for tt in (T_S2, T_S3, T_S5):
    whoosh(tt)
# montée vers le logo, impact + scintillement à 27.5 s
add(sfx, noise_sweep(2.0, 200, 7000, vel=0.45, rise=True), T_S4 - 2.0 + 0.2, 1.0, 0)
add(sfx, taiko(0.95), T_S4 + 0.2, 1.0, 0)
for i, m in enumerate([93, 98, 101, 105]):
    chime(T_S4 + 0.26 + i * 0.12, m, 0.12)
# bascule texte-écran (légers « tics »)
for tt in (word_t('hébergement'), word_t('transport'), word_t('restauration'), word_t('loisirs'), word_t('bien-être'), word_t('voyageurs'), word_t('diaspora'), word_t('investisseurs')):
    add(sfx, djembe_slap(0.18), tt, 1.0, 0.3)
# carton d'appel à l'action + signature
add(sfx, taiko(0.8), T_URL, 1.0, 0)
whoosh(T_URL, 0.9, 0.3)
chime(T_WEL, 81, 0.28)
chime(T_BIEN, 86, 0.22)
chime(T_BIEN + 0.9, 90, 0.16)
sfx = np.tanh(sfx * 1.2) / np.tanh(1.2)
sfx = sfx / (np.abs(sfx).max() + 1e-9) * 0.8
wavfile.write("public/assets/sound-effects/sfx.wav", SR, (sfx * 32767).astype(np.int16))
print("OK", mix.shape, mix.dtype)
