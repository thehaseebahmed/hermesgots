"""The Smart cleanup prompt bench: the phone's local cleanup models, run on a host over fixtures.

The prompts are the Android app's own raw resources, so editing a prompt the app ships is the same
edit the bench runs, and the model runs through the phone's own turn (`smart_complete.h`, built for
the host as `smart_cli`). A fixture is one dictated text plus the checks its reply must pass.
"""

from __future__ import annotations

from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RAW = ROOT / "app-next" / "android" / "app" / "src" / "main" / "res" / "raw"
PROMPT = RAW / "smart_cleanup_prompt.txt"
FIXTURES = HERE / "fixtures.json"
PASS_CASES = HERE / "pass_cases.txt"
EVAL = HERE / "eval.json"
MODELS = Path.home() / ".cache" / "gots-smart-cleanup"
RUNNER = ROOT / ".scratch" / "smart-cli" / "smart_cli"

# The Smart engines, as `LocalSttModels.SMART_ENGINES` names them: each one's GGUF, where it
# downloads from, and the raw resource its prompt is (`SmartTurn.promptFile`).
ENGINES = {
    "coot": {
        "file": "coot-scribe-0.8b-Q4_K_M.gguf",
        "repo": "Coot-AI/coot-scribe-0.8b",
        "prompt": RAW / "smart_cleanup_prompt.txt",
    },
    "muesli": {
        "file": "qwen35-0.8b-muesli-v12-Q4_K_M.gguf",
        "repo": "Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf",
        "prompt": RAW / "smart_cleanup_prompt_muesli.txt",
    },
    "emberon": {
        "file": "Emberon-2-Q4_K_M.gguf",
        "repo": "PromethicLabs/Emberon-2",
        "prompt": RAW / "smart_cleanup_prompt_emberon.txt",
    },
    "speakoflow": {
        "file": "SpeakoFlow-Mini-0.8B-Q4_K_M.gguf",
        "repo": "SpeakoFlow/speakoflow-mini",
        "prompt": RAW / "smart_cleanup_prompt_speakoflow.txt",
    },
}


def model_url(engine: str) -> str:
    one = ENGINES[engine]
    return f"https://huggingface.co/{one['repo']}/resolve/main/{one['file']}"
