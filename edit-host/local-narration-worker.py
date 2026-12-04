"""Private stdio worker for the locally cached Qwen3-TTS CustomVoice model."""

import contextlib
import json
import sys
import wave


STYLE = "标准普通话广播男声，声音沉稳清晰，咬字准确，语速适中，停顿自然。"
PRESETS = {"Uncle_Fu": ("Chinese", STYLE), "Ryan": ("English", "Clear, natural male narration.")}


def main():
    with contextlib.redirect_stdout(sys.stderr):
        import numpy as np
        from mlx_audio.tts.utils import load_model

        model = load_model(sys.argv[1])

    for line in sys.stdin:
        request = json.loads(line)
        try:
            with contextlib.redirect_stdout(sys.stderr):
                language, style = PRESETS[request["voice"]]
                results = list(model.generate_custom_voice(
                    text=request["text"], speaker=request["voice"], language=language, instruct=style,
                ))
                if not results:
                    raise ValueError("no speech generated")
                rate = results[0].sample_rate
                audio = np.concatenate([np.asarray(item.audio).reshape(-1) for item in results])
                seconds = audio.size / rate
                if not 0.1 <= seconds <= 150 or not np.isfinite(audio).all() or np.max(np.abs(audio)) < 0.001:
                    raise ValueError("invalid speech generated")
                pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2")
                with open(request["output"], "xb") as target, wave.open(target, "wb") as wav:
                    wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
                    wav.writeframes(pcm.tobytes())
            response = {"id": request["id"], "ok": True, "seconds": seconds}
        except Exception:
            response = {"id": request["id"], "ok": False}
        print(json.dumps(response), flush=True)


if __name__ == "__main__":
    main()
