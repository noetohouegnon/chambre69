#!/usr/bin/env bash
# Masterisation : image convertie en yuv420p BT.709 (plage TV, compatible réseaux sociaux) et audio normalisé
# (EBU R128, -16 LUFS intégrés, crête -1,5 dBTP).
# Usage : scripts/master.sh out/vertical-raw.mp4 out/welcome-to-benin-vertical.mp4
set -euo pipefail
in="$1"; out="$2"  # 3e argument optionnel : CRF vidéo (17 par défaut ; 20 pour un fichier plus léger)
stats=$(ffmpeg -hide_banner -nostats -i "$in" -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -vn -f null - 2>&1 | sed -n '/^{/,/^}/p')
g() { echo "$stats" | grep "\"$1\"" | sed -E 's/.*: "([^"]+)".*/\1/'; }
ffmpeg -hide_banner -y -i "$in" \
  -vf "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p" -c:v libx264 -preset slow -crf "${3:-17}" \
  -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true" \
  -c:a aac -b:a 256k -ar 48000 -movflags +faststart "$out"
