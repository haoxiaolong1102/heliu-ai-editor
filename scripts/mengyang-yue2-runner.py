#!/usr/bin/env python3
"""Translate the local Mengyang music job to a pinned YuE2 MLX session."""

import argparse
import json
import os
from pathlib import Path
import secrets
import sys


class InvalidScore(ValueError):
    pass


def request(path):
    if path.stat().st_size > 16 * 1024:
        raise ValueError('Music request is too large')
    data = json.loads(path.read_text(encoding='utf-8'))
    style = data['style']
    lyrics = data.get('lyrics', '')
    seconds = data['seconds']
    if not isinstance(style, str) or not style.strip() or len(style) > 600:
        raise ValueError('Invalid music style')
    if not isinstance(lyrics, str) or len(lyrics) > 2400 or '\x00' in style + lyrics:
        raise ValueError('Invalid music text')
    if type(seconds) is not int or not 5 <= seconds <= 45:
        raise ValueError('Invalid music duration')
    return style.strip(), lyrics.strip(), seconds


def write_wav(output, result, seconds):
    import numpy as np
    import soundfile as sf

    rate = result.sample_rate
    samples = np.array(result.audio[:rate * seconds], dtype=np.float32, copy=True)
    if len(samples) < rate / 2 or not np.isfinite(samples).all() or np.max(np.abs(samples)) < 1e-4:
        raise ValueError('YuE2 returned invalid or empty audio')
    fade = min(round(rate * .16), len(samples) // 2)
    shape = (fade,) + (1,) * (samples.ndim - 1)
    samples[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32).reshape(shape)
    tmp = output / 'audio.part.wav'
    sf.write(tmp, samples, rate, subtype='PCM_16')
    os.replace(tmp, output / 'audio.wav')


def render(runtime, output, style, lyrics, seconds):
    from lyra.pipeline import YuE2Pipeline

    instrumental = not lyrics
    if instrumental:
        # The official skill moves planned vocal notes to the instrumental track.
        sys.path.insert(0, str(runtime / 'upstream/skills/yue2-music/instrumental/scripts'))
        from instrumentalize import convert_score

        style = f'Instrumental, {style}. No vocals, no singing, no humming, no choir.'

    seed = secrets.randbelow(2**31)
    prompt = f'{style} Compact arrangement for a {seconds}-second cue.'
    options = {'min_tokens': seconds * 25, 'max_tokens': (seconds + 1) * 25}
    print('yue2:loading_model', flush=True)
    with YuE2Pipeline.from_pretrained(
        runtime / 'model', vae=runtime / 'vae', precision='8bit',
        local_files_only=True, memory_budget_gib=12, vae_core_frames=128,
        progress=os.isatty(2),
    ) as pipe:
        score = None
        if instrumental:
            print('yue2:composing', flush=True)
            for attempt in range(2):
                plan = pipe.plan(style=prompt, lyrics='[Intro]\n\n[Verse]\n\n[Outro]\n', seed=seed + attempt)
                if plan.abc:
                    (output / f'source-{attempt + 1}.abc').write_text(plan.abc, encoding='utf-8')
                try:
                    if plan.truncated or not plan.abc:
                        raise ValueError('YuE2 score was empty or incomplete')
                    score, _ = convert_score(plan.abc)
                    seed += attempt
                    break
                except ValueError as error:
                    if attempt == 1:
                        raise InvalidScore('YuE2 could not prepare an instrumental score') from error
        print('yue2:rendering_music', flush=True)
        result = pipe(style=prompt, lyrics=lyrics, abc=score, seed=seed, semantic_sampling=options)
    write_wav(output, result, seconds)
    print(json.dumps({'model': 'm-a-p/YuE2-3B', 'engine': 'MLX 8-bit', 'seed': seed,
                      'duration': min(len(result.audio) / result.sample_rate, seconds), 'timing': result.timing}), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--runtime', type=Path, required=True)
    parser.add_argument('--request', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if not args.output.is_dir() or any(args.output.iterdir()):
        parser.error('The job output must be a new, empty directory')
    style, lyrics, seconds = request(args.request)
    try:
        render(args.runtime, args.output, style, lyrics, seconds)
    except MemoryError:
        print('yue2-error:memory', flush=True)
        raise
    except FileNotFoundError:
        print('yue2-error:weights', flush=True)
        raise
    except InvalidScore:
        print('yue2-error:score', flush=True)
        raise


if __name__ == '__main__':
    main()
