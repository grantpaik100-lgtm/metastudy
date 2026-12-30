"""맥 안에서 한국어 음성을 글로 바꾼다. 음성을 외부로 보내지 않는다.

worker.py가 일이 있을 때만 띄우고, 한 줄에 요청 하나({"path": ...})를 받아 한 줄로 답한다.
직접 실행: python engine.py 녹음파일
"""
import json
import re
import sys

import av
import mlx_whisper
import numpy as np
import torch
from silero_vad import get_speech_timestamps, load_silero_vad

MODEL = "mlx-community/whisper-large-v3-turbo-q4"
RATE = 16000
WINDOW = 28 * RATE  # Whisper가 한 번에 듣는 30초보다 조금 짧게 묶는다.
MIN_SPEECH = int(0.4 * RATE)
# 말이 없는 구간에서 Whisper가 자주 지어내는 자막 문구. 문장 전체가 이 문구일 때만 버린다(실제 회의 녹음에서 확인).
INVENTED = re.compile(r"(시청해 ?주셔서 감사합니다|다음 (영상|시간)에서? (만나요|뵙겠습니다)|구독과 좋아요.{0,15}|MBC 뉴스.{0,15}|한글 ?자막 by .{0,15}|자막 제공.{0,40})[.! ]*")
vad = None


def decode(path):
    resampler = av.AudioResampler(format="s16", layout="mono", rate=RATE)
    parts = []
    with av.open(path) as container:
        for frame in container.decode(audio=0):
            parts += [f.to_ndarray()[0] for f in resampler.resample(frame)]
    if parts:
        parts += [f.to_ndarray()[0] for f in resampler.resample(None)]
    return np.concatenate(parts) if parts else np.zeros(0, np.int16)


def speech(samples):
    """말하는 구간만 고른다. 조용한 구간을 넘기면 Whisper가 없는 말을 지어낸다."""
    global vad
    vad = vad or load_silero_vad(onnx=True)
    out, block = [], 600 * RATE  # 긴 파일도 메모리를 적게 쓰도록 10분씩 본다.
    for base in range(0, len(samples), block):
        x = torch.from_numpy(samples[base:base + block].astype(np.float32) / 32768)
        out += [(base + s["start"], base + s["end"]) for s in get_speech_timestamps(
            x, vad, sampling_rate=RATE, threshold=0.5, min_speech_duration_ms=250,
            min_silence_duration_ms=500, speech_pad_ms=200, max_speech_duration_s=WINDOW / RATE)]
    return out


def groups(spans):
    group, size = [], 0
    for start, end in spans:
        if group and (size + end - start > WINDOW or start - group[-1][1] > 5 * RATE):
            yield group
            group, size = [], 0
        group.append((start, end))
        size += end - start
    if group:
        yield group


def original_time(group, seconds):
    """이어 붙인 음성에서의 시각을 원래 녹음의 시각으로 되돌린다."""
    at = max(0, int(seconds * RATE))
    for start, end in group:
        if at <= end - start:
            return (start + at) / RATE
        at -= end - start
    return group[-1][1] / RATE


def keep(segment):
    text = segment["text"].strip()
    if not re.search(r"[가-힣A-Za-z0-9]", text) or segment["compression_ratio"] > 2.4 or segment["avg_logprob"] < -1:
        return False
    return not INVENTED.fullmatch(text)


def transcribe(samples, language="ko", progress=None):
    segments = []
    for group in groups(speech(samples)):
        spoken = sum(end - start for start, end in group)
        if spoken < MIN_SPEECH:
            continue
        audio = np.concatenate([samples[s:e] for s, e in group]).astype(np.float32) / 32768
        result = mlx_whisper.transcribe(audio, path_or_hf_repo=MODEL, language=language,
                                        condition_on_previous_text=False, verbose=None)
        for s in result["segments"]:
            if keep(s):
                start = original_time(group, s["start"])
                segments.append({"start": round(start, 2), "end": round(max(start, original_time(group, s["end"])), 2),
                                 "text": s["text"].strip()})
        if progress:
            progress(group[-1][1] / RATE)
    return segments


def main():
    if len(sys.argv) > 1:
        samples = decode(sys.argv[1])
        for s in transcribe(samples, progress=lambda t: print(f"{t / 60:.1f}분까지", file=sys.stderr, flush=True)):
            print(f"[{int(s['start']) // 60}:{int(s['start']) % 60:02d}] {s['text']}", flush=True)
        return
    for line in sys.stdin:
        try:
            samples = decode(json.loads(line)["path"])
            answer = {"segments": transcribe(samples), "duration": len(samples) / RATE}
        except Exception as error:  # 한 조각이 잘못돼도 나머지는 계속한다.
            answer = {"error": f"{type(error).__name__}: {error}"[:300]}
        print("RESULT " + json.dumps(answer, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
