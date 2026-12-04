import argparse

import numpy as np
import soundfile as sf
from mlx_audio.tts.utils import load_model


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--speaker", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--style", required=True)
    parser.add_argument("--text", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    model = load_model(args.model)
    results = list(model.generate_custom_voice(
        text=args.text, speaker=args.speaker, language="Chinese", instruct=args.style,
    ))
    if not results:
        raise RuntimeError("Qwen 没有生成语音")
    audio = np.concatenate([np.asarray(result.audio).reshape(-1) for result in results])
    if not audio.size or not np.isfinite(audio).all():
        raise RuntimeError("Qwen 返回空音频或无效采样")
    sf.write(args.output, audio, results[0].sample_rate)


if __name__ == "__main__":
    main()
