#!/bin/bash
# Temporary: from a clean machine to a pull request's recordings, each step timed
set -euo pipefail
cd "$(dirname "$0")/.."
engine=$1; models=/tmp/models; say=/tmp/result.jsonl; : > $say; mkdir -p $models
step() { local name=$1 from; shift; from=$(date +%s.%N); "$@"; echo "{\"step\":\"$name\",\"s\":$(echo "$(date +%s.%N) $from" | awk '{printf "%.1f", $1-$2}')}" | tee -a $say; }
ffmpeg_() { sudo apt-get update -qq; sudo apt-get install -y -qq --no-install-recommends ffmpeg > /dev/null; }
packages() {
  case $engine in
    kitten) uv sync --script speak.py --quiet; python=$(uv python find --script speak.py);;
    piper*) uv venv -q --python 3.12 /tmp/env; python=/tmp/env/bin/python; uv pip install -q --python $python 'piper-tts[alignment]==1.9.3';;
    linnet) uv venv -q --python 3.12 /tmp/env; python=/tmp/env/bin/python; uv pip install -q --python $python linnet-tts==0.4.0;;
  esac; }
model() {
  case $engine in
    kitten) $python -c "
import sys; sys.path.insert(0, '.')
import speak; speak.Reader()";;
    piper) (cd $models && $python -m piper_tts.download_voices en_GB-cori-medium en_GB-alba-medium en_GB-northern_english_male-medium en_GB-vctk-medium);;
    piper-low) (cd $models && $python -m piper_tts.download_voices en_US-amy-low en_US-danny-low);;
    linnet) curl -fsSL https://api.github.com/repos/VoxRT/LinnetTTS/releases/tags/weights-v2 | $python -c "import json,sys; print(*[a['browser_download_url'] for a in json.load(sys.stdin)['assets'] if 'fp32' not in a['name']], sep='\n')" | (cd $models && xargs -n1 curl -fsSLO); ls -l $models; cd $models; for f in *.tar.gz *.zip; do [ -f "$f" ] && { case $f in *.zip) unzip -qo $f;; *) tar xzf $f;; esac; }; done; cd - > /dev/null; find $models -name '*fp32*' -delete;;
  esac; }
step ffmpeg ffmpeg_
step packages packages
step model model
[ $engine = kitten ] && size=$(du -smc $(dirname $(dirname $python)) ~/.cache/huggingface | tail -1 | cut -f1) || size=$(du -smc /tmp/env $models | tail -1 | cut -f1)
echo "{\"cpu\":\"$(lscpu | grep 'Model name' | head -1 | sed 's/.*: *//')\",\"arch\":\"$(uname -m)\",\"cores\":$(nproc),\"installed_mb\":$size}" | tee -a $say
for way in "4 1" "2 2" "1 4"; do rm -rf /tmp/out; $python bench/bench.py $engine $models $way | tail -1 | tee -a $say; done
echo "::notice title=$engine $(uname -m)::$(paste -sd' ' $say)"
