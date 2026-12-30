"""What a run measures on a host rather than in a test.

``dictation/`` measures what a take costs the host that hears it (ADR 0075). Run it with
``python3 -m bench.dictation``; its ``README.md`` says what it measures and what it refuses to.

``smart_cleanup/`` runs the phone's Smart cleanup prompt and local model over fixtures before an APK
is built. Run it with ``python3 -m bench.smart_cleanup``.
"""
