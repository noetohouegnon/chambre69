#!/usr/bin/env python3
"""Sous-titres SRT depuis les timings mot à mot de la voix off (décalage = VOICE_OFFSET du film)."""
import json, textwrap
OFFSET = json.load(open('src/config/cues.json'))['lead']
words = json.load(open('public/assets/voiceover/words.json'))['words']
words = [w for w in words if w.get('type') == 'word']

def ts(t):
    h, rem = divmod(t, 3600); m, s = divmod(rem, 60)
    return f"{int(h):02d}:{int(m):02d}:{int(s):02d},{int(round((s - int(s)) * 1000)):03d}"

segs, cur = [], []
for w in words:
    cur.append(w)
    txt = ' '.join(x['text'] for x in cur)
    end = w['text'].rstrip().endswith(('.', '?', '!', '…')) 
    if (end and len(txt) > 18) or len(txt) > 70:
        segs.append(cur); cur = []
if cur: segs.append(cur)

out = []
starts = [sg[0]['start'] + OFFSET for sg in segs]
for i, sg in enumerate(segs, 1):
    txt = ' '.join(x['text'] for x in sg).replace('Welcome to Bénine', 'Welcome to benin')
    lines = textwrap.wrap(txt, 38)
    start = sg[0]['start'] + OFFSET
    end = sg[-1]['end'] + OFFSET + 0.25
    if i < len(segs):
        end = min(end, starts[i] - 0.03)
    out.append(f"{i}\n{ts(start)} --> {ts(end)}\n" + '\n'.join(lines) + '\n')
open('out/welcome-to-benin-subtitles.srt', 'w', encoding='utf-8').write('\n'.join(out))
print(len(segs), 'sous-titres')
