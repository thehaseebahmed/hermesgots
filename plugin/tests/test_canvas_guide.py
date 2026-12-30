"""The canvas guide as a system-prompt section, the skills it names and the review hook beside them.

Run: python3 -m unittest plugin.tests.test_canvas_guide -v

The section's state is one registration per process, so each case stands in for one plugin load
and puts the module's own answer back first.
"""

from __future__ import annotations

import importlib.util
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest import mock

from plugin import canvas_guide

ARTIFACT = Path(canvas_guide.__file__).parent / "canvas" / "prompt.txt"
UNREGISTERED = canvas_guide._refusal


class FakeCtx:
    """The one part of Hermes's plugin context a section needs, and what it was handed.

    Its lack of `register_skill` is deliberate: this is the host the plugin ships ahead of, which
    takes its section and has never heard of a bundled skill.
    """

    def __init__(self, *, refuses: bool = False) -> None:
        self.calls = []
        self.refuses = refuses

    def register_system_prompt_section(self, section_id, content, **kwargs):
        if self.refuses:
            raise ValueError("this Hermes refuses a section")
        self.calls.append({"id": section_id, "content": content, **kwargs})
        return object()


class SkillCtx(FakeCtx):
    """That context with the skill API beside it, recording each skill Hermes was handed."""

    def __init__(self, *, refuses: bool = False) -> None:
        super().__init__(refuses=refuses)
        self.skills = []

    def register_skill(self, name, path, description="", frontmatter=None):
        self.skills.append({"name": name, "path": Path(path), "description": description})
        return True


class SectionState(unittest.TestCase):
    def setUp(self) -> None:
        state = mock.patch.object(canvas_guide, "_refusal", UNREGISTERED)
        state.start()
        self.addCleanup(state.stop)


class RegistrationTest(SectionState):
    def test_registers_under_the_id_the_client_reads(self) -> None:
        ctx = FakeCtx()
        self.assertTrue(canvas_guide.register(ctx))
        self.assertEqual(ctx.calls[0]["id"], "canvas")
        self.assertEqual(ctx.calls[0]["position"], "after_memory")

    def test_a_canvas_session_is_told_the_artifact(self) -> None:
        ctx = FakeCtx()
        canvas_guide.register(ctx)
        told = ctx.calls[0]["content"]
        text = ARTIFACT.read_text(encoding="utf-8")
        with mock.patch.object(canvas_guide, "is_canvas_session", return_value=True):
            self.assertEqual(
                told({"session_id": "s", "profile_name": "default", "cwd": "/tmp"}), text
            )
        with mock.patch.object(canvas_guide, "is_canvas_session", return_value=False):
            self.assertEqual(told({"session_id": "s"}), "")
        # Over its cap the host drops a section whole rather than truncating it, so the section it
        # was handed has to be under the one the generator and the app's test hold it to.
        self.assertLessEqual(len(text), 4_000)

    def test_a_host_that_predates_the_section_is_told_nothing_about_it(self) -> None:
        ctx = SimpleNamespace(register_hook=lambda *args: None)
        self.assertFalse(canvas_guide.register(ctx))
        self.assertFalse(canvas_guide.ready())

    def test_a_refused_section_leaves_the_plugin_running(self) -> None:
        # The call raises for anything this Hermes doesn't like, and an unguarded one would take
        # every route of the plugin down with it. It still says so in the log.
        with self.assertLogs("plugin.canvas_guide", level="WARNING"):
            self.assertFalse(canvas_guide.register(FakeCtx(refuses=True)))
        self.assertFalse(canvas_guide.ready())


class SkillRegistrationTest(SectionState):
    """The three design skills the canvas guide names, handed to a host that can hold them."""

    def test_the_three_skills_are_registered_with_the_files_that_carry_them(self) -> None:
        ctx = SkillCtx()
        canvas_guide.register(ctx)
        self.assertEqual(
            [skill["name"] for skill in ctx.skills],
            ["canvas-craft", "impeccable", "web-design-guidelines", "transitions-dev"],
        )
        self.assertEqual(tuple(canvas_guide.SKILLS), tuple(skill["name"] for skill in ctx.skills))
        for skill in ctx.skills:
            # A path the host can't read is a skill that doesn't load, so it is the file that is
            # checked here rather than the name it was handed under.
            self.assertTrue(
                skill["path"].is_file(),
                f"{skill['name']} was registered with {skill['path']}, which isn't a file.",
            )
            self.assertEqual(skill["path"].name, "SKILL.md")
            self.assertEqual(skill["path"].parent.name, skill["name"])

    def test_each_skill_is_listed_by_its_own_description(self) -> None:
        # Hermes lists a skill by what it was registered with, not by what its file says: a name
        # handed over bare is a row with nothing under it, and this guide sends a session to that
        # listing to choose between the three.
        ctx = SkillCtx()
        canvas_guide.register(ctx)
        for skill in ctx.skills:
            said = skill["description"]
            self.assertTrue(said, f"{skill['name']} was registered with no description")
            self.assertIn(said, skill["path"].read_text(encoding="utf-8"))
            self.assertNotIn("\n", said)

    def test_a_host_without_the_skill_api_still_loads(self) -> None:
        # The plugin ships ahead of the host it runs on: this Hermes takes the section, has no
        # `register_skill`, and must still load with every route it serves.
        ctx = FakeCtx()
        self.assertTrue(canvas_guide.register(ctx))
        self.assertEqual([call["id"] for call in ctx.calls], ["canvas"])
        self.assertFalse(hasattr(ctx, "register_skill"))

    def test_a_missing_folder_logs_and_the_others_still_register(self) -> None:
        # A skill removed from an install doesn't fail: it says so in the log and the other two are
        # handed over, since the guide names three and one folder is not the plugin.
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in ("impeccable", "transitions-dev"):
                (root / name).mkdir()
                (root / name / "SKILL.md").write_text(f"---\nname: {name}\n---\n", encoding="utf-8")
            ctx = SkillCtx()
            with mock.patch.object(canvas_guide, "SKILLS_ROOT", root):
                with self.assertLogs("plugin.canvas_guide", level="WARNING"):
                    canvas_guide.register(ctx)
        self.assertEqual([skill["name"] for skill in ctx.skills], ["impeccable", "transitions-dev"])


class BackgroundReviewHookTest(SectionState):
    """The automatic memory/skill review leaves the plugin's bundled skills alone (ADR 0300)."""

    def host(self, hooks=("pre_background_review",)):
        """A stand-in `hermes_cli.plugins` module carrying the host's own allow-list."""
        module = ModuleType("hermes_cli.plugins")
        module.VALID_HOOKS = set(hooks)
        return {"hermes_cli": ModuleType("hermes_cli"), "hermes_cli.plugins": module}

    def test_the_hook_answers_skip_skills_whether_memory_is_in_scope(self) -> None:
        # The payload names no skills and says only whether memory is in scope. `skip_skills`
        # skips a skill-only review and runs a combined one memory-only, so the one answer is safe
        # for both (Hermes agent/background_review.py).
        for review_memory in (False, True):
            with self.subTest(review_memory=review_memory):
                self.assertEqual(
                    canvas_guide.skip_skill_review(review_memory=review_memory, session_id="s"),
                    {"action": "skip_skills"},
                )

    def test_a_profile_without_a_bundled_skill_is_left_alone(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            with mock.patch.object(canvas_guide, "SKILLS_ROOT", Path(folder)):
                self.assertIsNone(canvas_guide.skip_skill_review(review_memory=False))

    def test_the_hook_never_raises(self) -> None:
        with mock.patch.object(canvas_guide, "SKILLS_ROOT", object()):
            self.assertIsNone(canvas_guide.skip_skill_review(review_memory=False))

    def test_hands_the_hook_to_a_host_that_knows_it(self) -> None:
        taken = []
        with mock.patch.dict(sys.modules, self.host()):
            registered = canvas_guide.register_review_hook(lambda name, callback: taken.append((name, callback)))
        self.assertTrue(registered)
        self.assertEqual(taken, [(canvas_guide.REVIEW_HOOK, canvas_guide.skip_skill_review)])

    def test_an_older_host_is_not_handed_the_hook(self) -> None:
        # An old host stores an unknown hook and logs a warning, so the host's own allow-list is
        # asked before registering.
        taken = []
        with mock.patch.dict(sys.modules, self.host(hooks=("pre_tool_call",))):
            registered = canvas_guide.register_review_hook(lambda name, callback: taken.append(name))
        self.assertFalse(registered)
        self.assertEqual(taken, [])

    def test_a_host_without_the_allow_list_fails_soft(self) -> None:
        with mock.patch.dict(sys.modules, {"hermes_cli": None, "hermes_cli.plugins": None}):
            self.assertFalse(canvas_guide.register_review_hook(lambda *args: None))

    def test_a_refusing_host_still_loads_the_plugin(self) -> None:
        import plugin
        from plugin.tests import _helpers

        registered = set()
        ctx = _helpers.Context()
        recording = ctx.register_hook

        def register_hook(name, callback):
            if name == canvas_guide.REVIEW_HOOK:
                raise RuntimeError("this Hermes refuses the review hook")
            recording(name, callback)
            registered.add((name, id(callback)))

        ctx.register_hook = register_hook
        with (
            mock.patch.dict(sys.modules, self.host()),
            mock.patch.object(plugin.browser_gots, "_start_install", lambda: None),
            mock.patch.object(plugin.browser, "start_install", lambda *args, **kwargs: None),
        ):
            plugin.register(ctx)
        self.assertIn("api_server", ctx.platforms)
        self.assertNotIn(canvas_guide.REVIEW_HOOK, ctx.hooks)
        self.assertIn(("post_api_request", id(plugin.context.record)), registered)

    def test_the_plugin_registers_the_hook_with_the_other_hooks(self) -> None:
        import plugin
        from plugin.tests import _helpers

        ctx = _helpers.Context()
        with (
            mock.patch.dict(sys.modules, self.host()),
            mock.patch.object(plugin.browser_gots, "_start_install", lambda: None),
            mock.patch.object(plugin.browser, "start_install", lambda *args, **kwargs: None),
        ):
            plugin.register(ctx)
        self.assertEqual(ctx.hooks.get(canvas_guide.REVIEW_HOOK), [canvas_guide.skip_skill_review])

    def test_the_plugin_registers_no_hook_an_older_host_does_not_know(self) -> None:
        import plugin
        from plugin.tests import _helpers

        ctx = _helpers.Context()
        with (
            mock.patch.dict(sys.modules, self.host(hooks=("pre_tool_call",))),
            mock.patch.object(plugin.browser_gots, "_start_install", lambda: None),
            mock.patch.object(plugin.browser, "start_install", lambda *args, **kwargs: None),
        ):
            plugin.register(ctx)
        self.assertNotIn(canvas_guide.REVIEW_HOOK, ctx.hooks)


class ArtifactTest(unittest.TestCase):
    def test_the_artifact_fits_the_hosts_section_cap(self) -> None:
        # A section over the cap is dropped whole, so an artifact that outgrows it takes its
        # feature with it — the canvas guide did once, and the host said nothing about why.
        self.assertLessEqual(len(canvas_guide.TEXT), canvas_guide.LIMIT)

    def test_a_missing_artifact_does_not_break_the_import(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            copy = Path(folder) / "canvas_guide.py"
            shutil.copyfile(canvas_guide.__file__, copy)
            spec = importlib.util.spec_from_file_location("gots_guide_unreadable", copy)
            module = importlib.util.module_from_spec(spec)
            with self.assertLogs("gots_guide_unreadable", level="WARNING"):
                spec.loader.exec_module(module)
        self.assertEqual(module.TEXT, "")
        self.assertEqual(module.content(), "")
        self.assertFalse(module.register(FakeCtx()))
        self.assertFalse(module.ready())

    def test_an_artifact_over_the_limit_is_not_advertised(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            copy = Path(folder) / "canvas_guide.py"
            shutil.copyfile(canvas_guide.__file__, copy)
            sibling = Path(folder) / "canvas"
            sibling.mkdir()
            (sibling / "prompt.txt").write_text("x" * 4_001, encoding="utf-8")
            spec = importlib.util.spec_from_file_location("gots_guide_oversize", copy)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        self.assertGreater(len(module.TEXT), module.LIMIT)
        self.assertFalse(module.register(FakeCtx()))
        self.assertFalse(module.ready())


if __name__ == "__main__":
    unittest.main()
