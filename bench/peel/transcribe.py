"""Peel Listen 1 heard on a development machine, the way the phone hears it.

The mirror of `PeelFbank.kt`, `PeelTransducer.kt` and `PeelTokens.kt`: 80 kaldi log-mel frames in,
a greedy zipformer transducer over three ONNX graphs out, and the model's own capital and
punctuation marks folded on. The same recordings that are fed to the Kotlin engine give the same
words here (ADR 0349).
"""
import argparse
import sys
import wave

import numpy as np
import onnxruntime as ort

RATE = 16_000
FRAME = 400
SHIFT = 160
FFT = 512
BINS = 80
LOW_HZ = 20.0
HIGH_HZ = -400.0
EPSILON = np.float32(1.19209290e-07)
BLANK = 0
UNKNOWN = 7
CONTEXT = 3
NO_TOKEN = -1


def frames_of(samples):
    return 0 if samples < FRAME else (samples - FRAME) // SHIFT + 1


def _mel(hz):
    return 1127.0 * np.log1p(np.asarray(hz, dtype=np.float64) / 700.0)


def _hertz(mel):
    return 700.0 * np.expm1(np.asarray(mel, dtype=np.float64) / 1127.0)


def _banks():
    high = 0.5 * RATE + HIGH_HZ if HIGH_HZ <= 0 else HIGH_HZ
    low_mel, high_mel = _mel(LOW_HZ), _mel(high)
    centres = low_mel + (high_mel - low_mel) * np.arange(BINS + 2) / (BINS + 1)
    left, middle, right = centres[:-2], centres[1:-1], centres[2:]
    bins = np.arange(FFT // 2 + 1) * RATE / FFT
    at = _mel(bins)[None, :]
    up = (at - left[:, None]) / (middle[:, None] - left[:, None])
    down = (right[:, None] - at) / (right[:, None] - middle[:, None])
    inside = (at > left[:, None]) & (at < right[:, None])
    return np.where(inside, np.where(at <= middle[:, None], up, down), 0.0)


def fbank(x):
    """The features the encoder was trained on: one frame every 10 ms, 25 ms long."""
    x = np.asarray(x, dtype=np.float64)
    made = frames_of(len(x))
    if made <= 0:
        return np.zeros((0, BINS), dtype=np.float32)
    starts = SHIFT * np.arange(made)
    window = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(FRAME) / (FRAME - 1))) ** 0.85
    held = x[starts[:, None] + np.arange(FRAME)[None, :]].copy()
    held -= held.mean(axis=1, keepdims=True)
    previous = held.copy()
    held[:, 1:] -= 0.97 * previous[:, :-1]
    held[:, 0] -= 0.97 * previous[:, 0]
    held *= window
    spectrum = np.fft.rfft(held, n=FFT, axis=1)
    power = spectrum.real ** 2 + spectrum.imag ** 2
    return np.log(np.maximum(power @ _banks().T, EPSILON)).astype(np.float32)


def tidy(raw):
    """`he <cap> said <,>` becomes `He said,`, as the model card's own script folds its marks."""
    marks = {"<cap>", "<upp>", "<.>", "<,>", "<?>", "<unk>"}
    text = raw.replace("▁", " ")
    for mark in marks:
        text = text.replace(mark, f" {mark} ")
    out = []
    for word in text.split():
        if word == "<cap>" and out:
            at = next((i for i, c in enumerate(out[-1]) if "a" <= c <= "z"), -1)
            if at >= 0:
                out[-1] = out[-1][:at] + out[-1][at].upper() + out[-1][at + 1:]
        elif word == "<upp>" and out:
            out[-1] = out[-1].upper()
        elif word in ("<.>", "<,>", "<?>") and out:
            out[-1] += word[1]
        elif word not in ("<unk>", "<cap>", "<upp>"):
            out.append(word)
    return " ".join(out)


class Peel:
    def __init__(self, folder, threads=2):
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        load = lambda name: ort.InferenceSession(f"{folder}/{name}", options, providers=["CPUExecutionProvider"])
        self.encoder = load("encoder.int8.onnx")
        self.decoder = load("decoder.int8.onnx")
        self.joiner = load("joiner.int8.onnx")
        with open(f"{folder}/tokens.txt", encoding="utf-8") as held:
            self.pieces = [line.rsplit(" ", 1)[0] for line in held.read().splitlines() if line.strip()]

    def _predict(self, ids):
        return self.decoder.run(None, {"y": np.array([ids], dtype=np.int64)})[0]

    def transcribe(self, samples):
        samples = np.asarray(samples, dtype=np.float32)
        if len(samples) < RATE:  # the model needs at least one second
            samples = np.pad(samples, (0, RATE - len(samples)))
        features = fbank(samples)
        if not len(features):
            return ""
        encoded, lengths = self.encoder.run(
            None, {"x": features[None], "x_lens": np.array([len(features)], dtype=np.int64)}
        )
        encoded, made = encoded[0], int(lengths[0])
        history, said = [NO_TOKEN] * CONTEXT, []
        history[-1] = BLANK
        answer = self._predict(history)
        for frame in range(made):
            logits = self.joiner.run(
                None, {"encoder_out": encoded[frame : frame + 1], "decoder_out": answer}
            )[0][0]
            best = int(np.argmax(logits))
            if best in (BLANK, UNKNOWN):
                continue
            said.append(best)
            history = (history + [best])[-CONTEXT:]
            answer = self._predict(history)
        return tidy("".join(self.pieces[i] for i in said))


def read_wav(path):
    with wave.open(path, "rb") as held:
        assert held.getframerate() == RATE and held.getnchannels() == 1, "16 kHz mono 16-bit PCM only"
        assert held.getsampwidth() == 2, "16 kHz mono 16-bit PCM only"
        return np.frombuffer(held.readframes(held.getnframes()), dtype="<i2").astype(np.float32) / 32768.0


def self_check():
    """The marks and the framing, without a model: a silent frame is the log floor."""
    assert frames_of(399) == 0 and frames_of(400) == 1 and frames_of(1600) == 8
    silent = fbank(np.zeros(800, dtype=np.float32))
    assert np.allclose(silent, np.log(float(EPSILON)), atol=1e-3), "a silent frame must be the floor"
    tone = (0.5 * np.sin(2 * np.pi * 440.0 * np.arange(1600) / RATE)).astype(np.float32)
    first = fbank(tone)[0, :4]
    assert np.allclose(first, [-11.63576, -10.92381, -11.62602, -12.46630], atol=1e-3), first
    assert tidy("hey <cap> peel <cap> <,>") == "Hey Peel,"
    assert tidy("how <cap> many liters <?>") == "How many liters?"
    assert tidy("hello <unk> there") == "hello there"
    print("self-check ok")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wav", nargs="?", help="16 kHz mono 16-bit PCM WAV to hear")
    parser.add_argument("--model", help="the folder holding encoder.int8.onnx, decoder.int8.onnx, joiner.int8.onnx and tokens.txt")
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--self-check", action="store_true")
    args = parser.parse_args()
    if args.self_check:
        self_check()
        return
    if not args.wav or not args.model:
        parser.error("a wav and --model are needed")
    print(Peel(args.model, args.threads).transcribe(read_wav(args.wav)))


if __name__ == "__main__":
    sys.exit(main())
