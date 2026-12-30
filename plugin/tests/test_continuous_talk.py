"""Call host contracts: no real provider, GitHub or network is contacted."""
import asyncio
import json
import sys
from contextvars import ContextVar
import uuid
import threading
import unittest
from types import ModuleType, SimpleNamespace
from unittest.mock import patch, AsyncMock

from plugin import continuous_talk as talk, chats, outbox, store, sessions, research
from plugin.tests._helpers import temp_hermes_home, wire, route, RouteAdapter


class ContinuousTalkTest(unittest.TestCase):
    def setUp(self):
        self.home = temp_hermes_home(self)
        self.path = store.db_path(self.home)
        self.call_id = str(uuid.uuid4())
        self.bot = "host:https://example.invalid"
        self.call = talk.open_call(self.path, self.bot, self.call_id)
        self.session = self.call["session_id"]
        self.patch = patch.object(talk.outbox, "watch")
        self.watch = self.patch.start()
        self.addCleanup(self.patch.stop)
        self.addCleanup(patch.stopall)
        patch.object(talk.link, "profile_name", return_value="default").start()
        patch.object(talk.link, "authorization", return_value="Bearer synthetic").start()

    def test_chat_creation_idempotent_and_work_outlives_call(self):
        self.assertEqual(talk.open_call(self.path, self.bot, self.call_id), self.call)
        self.assertEqual(chats.one(self.path, self.call_id)["value"]["title"], "Call")
        args = {"action":"start_chat","title":"Plan a launch","message":"Summarize launch ideas"}
        item = talk.dispatch(self.path,self.session,args)["work"][0]
        self.assertEqual(item["status"],"queued")
        self.assertEqual(talk.dispatch(self.path,self.session,args)["work"][0]["id"],item["id"])
        self.assertEqual(len(outbox.read(self.path,item["session_id"])["items"]),1)
        self.assertEqual(chats.one(self.path,item["id"])["value"]["title"],"Plan a launch")
        self.assertEqual(chats.one(self.path,item["id"])["value"]["profileId"],self.bot)
        talk.end_call(self.path,self.session)
        self.assertEqual(len(outbox.read(self.path,item["session_id"])["items"]),1)
        with self.assertRaises(talk.TalkError):
            talk.dispatch(self.path,self.session,{"action":"start_chat","message":"Another task"})

    def test_code_job_uses_workspace_accept_edits_and_real_queue(self):
        with patch.object(sessions,"projects",return_value={"p1":SimpleNamespace(name="Project",archived=False)}), \
             patch.object(sessions,"ensure",return_value={"path":"/tmp/example-worktree"}) as ensure, \
             patch.object(sessions,"apply_cwd") as cwd, \
             patch.object(talk.prompt_builder,"run_instructions",return_value="Project prompt"):
            self.assertEqual(talk.dispatch(self.path,self.session,{"action":"projects"})["projects"],[{"id":"p1","name":"Project"}])
            result=talk.dispatch(self.path,self.session,{"action":"start_code","project_id":"p1","message":"Improve the card"})["work"][0]
            self.assertEqual(ensure.call_args.args[-1],"accept_edits")
            cwd.assert_called_once_with(result["session_id"],"/tmp/example-worktree")
            chat=chats.one(self.path,result["id"])["value"]
            self.assertEqual((chat["projectId"],chat["mode"]),("p1","accept_edits"))
            self.assertEqual(outbox.read(self.path,result["session_id"])["items"][0]["text"],"Improve the card")

    def test_research_creates_native_mission_without_bypassing_brief(self):
        with patch.object(research,"available",return_value=None),patch.object(research,"spawn") as spawn:
            found=talk.dispatch(self.path,self.session,{"action":"start_research","research_type":"compare","message":"Compare two libraries"})["work"][0]
            self.assertEqual(research.mission(self.path,found["id"])["stage"],"brief")
            spawn.assert_called_once()
            self.assertRaises(talk.TalkError,talk.dispatch,self.path,self.session,{"action":"follow_up","work_id":found["id"],"message":"Skip approval"})

    def test_followup_bound_to_owned_work_and_status_truthful(self):
        row=talk.dispatch(self.path,self.session,{"action":"start_chat","message":"Write a report"})["work"][0]
        self.assertRaises(talk.TalkError,talk.dispatch,self.path,self.session,{"action":"follow_up","work_id":"another-session","message":"Do something"})
        talk.dispatch(self.path,self.session,{"action":"follow_up","work_id":row["id"],"message":"Make it short"})
        self.assertEqual(len(outbox.read(self.path,row["session_id"])["items"]),2)
        with patch.object(talk,"_adapter",SimpleNamespace(_run_statuses={"r":{"session_id":row["session_id"],"status":"waiting_for_approval","created_at":1,"approval":{"command":"test"}}})):
            self.assertEqual(talk.work(self.path,self.session)[0]["status"],"needs_you")

    def test_slow_background_start_does_not_block_independent_calls_or_end(self):
        entered, resume = threading.Event(), threading.Event()
        original = talk._new_job
        jobs = []
        def slow(path, rec, args):
            entered.set()
            self.assertTrue(resume.wait(2))
            return original(path, rec, args)
        args = {"action": "start_chat", "message": "Start slow work"}
        with patch.object(talk, "_new_job", side_effect=slow):
            thread = threading.Thread(target=lambda: jobs.append(talk.dispatch(self.path, self.session, args)))
            thread.start()
            self.assertTrue(entered.wait(2))
            try:
                self.assertTrue(talk.dispatch(self.path, self.session, args)["pending"])
                second = talk.open_call(self.path, self.bot, str(uuid.uuid4()))
                self.assertNotEqual(second["session_id"], self.session)
                talk.end_call(self.path, self.session)
            finally:
                resume.set()
                thread.join(3)
            self.assertFalse(thread.is_alive())
            self.assertEqual(len(jobs), 1)
            self.assertEqual(len(talk.work(self.path, self.session)), 1)

    def test_compacted_session_prompt_is_reported_from_actual_run(self):
        row = talk.dispatch(self.path, self.session, {"action": "start_chat", "message": "Test job"})["work"][0]
        tip = "compacted-continuation"
        run = {"session_id": tip, "run_id": "r", "status": "running", "created_at": 1}
        with patch.object(sessions, "live_session", return_value=tip), \
             patch.object(talk, "_adapter", SimpleNamespace(_run_statuses={"r": run})), \
             patch.object(sessions, "prompts", return_value={row["session_id"]: {"kind": "question"}}) as prompts:
            self.assertEqual(talk.work(self.path, self.session)[0]["status"], "needs_you")
            self.assertEqual(prompts.call_args.args[1], {row["session_id"]: "r"})

    def test_failed_live_grant_can_retry_and_fallback_secret_is_refused(self):
        import sys
        from types import ModuleType
        live = ModuleType("speech.voice.live_engines")
        live.LiveSessionRequest = lambda **kwargs: kwargs
        live.create_live_session = unittest.mock.Mock(side_effect=[RuntimeError("bad provider"), {"token":"do-not-return", "auth_fallback": True, "release_id":"failed"}, {"token":"ephemeral", "release_id":"ok"}])
        live.release_live_session = unittest.mock.Mock()
        rec = talk.open_call(self.path, self.bot, str(uuid.uuid4()), "grok-live")
        with patch.dict(sys.modules, {"speech.voice.live_engines": live}), patch.object(talk, "capability", return_value={"mode":"grok-live"}):
            with self.assertRaises(RuntimeError): talk.live_session(self.path, rec["session_id"], "")
            with self.assertRaises(talk.TalkError): talk.live_session(self.path, rec["session_id"], "")
            live.release_live_session.assert_called_with("grok-live", "failed")
            self.assertEqual(talk.live_session(self.path, rec["session_id"], "")["token"], "ephemeral")
            self.assertFalse(talk._read(self.path,rec["session_id"]).get("live_opening"))
            talk.release(self.path, rec["session_id"])
            live.release_live_session.assert_called_with("grok-live", "ok")

    def test_routes_are_profile_authenticated_and_turns_are_bound(self):
        adapter = RouteAdapter()
        app = wire(self, adapter)
        prefix = "/api/plugins/gots/continuous-talk"
        status = route(app, prefix + "/status", "GET")
        turn = route(app, prefix + "/{session}/turn", "POST")
        request = SimpleNamespace(match_info={"session": self.session}, headers={"Authorization":"Bearer synthetic"},
                                  json=AsyncMock(return_value={"text":"Start work","request_id":str(uuid.uuid4())}))
        adapter.denied = {"status":401}
        self.assertEqual(asyncio.run(status(request)),adapter.denied)
        self.assertEqual(asyncio.run(turn(request)),adapter.denied)
        adapter.denied = None
        with patch.object(talk.outbox,"post",AsyncMock(return_value={"run_id":"exact-run"})) as post:
            response = asyncio.run(turn(request))
            self.assertEqual(response["status"],202)
            self.assertEqual(response["payload"]["run_id"],"exact-run")
            body=post.await_args.args[3]
            self.assertEqual(body["session_id"],self.session)
            self.assertIn("talk_manage",body["instructions"])
            self.assertIn("Start work",body["input"][0]["content"])
            request.match_info={"session":"gots-unrelated"}
            self.assertEqual(asyncio.run(turn(request))["status"],400)
            self.assertEqual(post.await_count,1)

    def test_tool_refuses_unrelated_or_ended_session(self):
        with patch.object(talk,"current_path",return_value=self.path):
            self.assertIn("error",json.loads(talk.handle({"action":"projects"},session_id="gots-unrelated")))
            talk.end_call(self.path,self.session)
            self.assertIn("error",json.loads(talk.handle({"action":"projects"},session_id=self.session)))


class AppCallIdentityTest(unittest.TestCase):
    """The real registered app route serves a directly connected profile without a Charm link."""

    def setUp(self):
        self.home = temp_hermes_home(self)
        self.path = store.db_path(self.home)
        self.adapter = RouteAdapter()
        self.app = wire(self, self.adapter)
        self.start = route(self.app, "/api/plugins/gots/continuous-talk", "POST")
        self.ready = patch.object(talk, "capability", return_value={"ready": True, "mode": "chained"})
        self.ready.start()
        self.addCleanup(self.ready.stop)

    def request(self, bot=None, call_id=None):
        return SimpleNamespace(query={"bot": bot} if bot is not None else {},
                               headers={"Authorization": "Bearer synthetic"},
                               json=AsyncMock(return_value={"call_id": call_id or str(uuid.uuid4())}))

    def test_direct_connection_has_no_link_or_charm_token(self):
        self.assertFalse(talk.link.load_state(self.home).get("url"))
        bot = "host:https://my-hermes.example/path"
        req = self.request(bot)
        self.adapter.denied = {"status": 401}
        self.assertEqual(asyncio.run(self.start(req)), self.adapter.denied)
        self.assertEqual(req.json.await_count, 0)
        self.adapter.denied = None
        answer = asyncio.run(self.start(req))
        self.assertEqual(answer["status"], 200, answer)
        chat = chats.one(self.path, answer["payload"]["chat_id"])["value"]
        self.assertEqual(chat["profileId"], bot)
        call = talk._read(self.path, answer["payload"]["session_id"])
        self.assertEqual(call["bot_id"], bot)
        self.assertFalse(talk.link.load_state(self.home).get("url"))
        charm = route(self.app, "/api/plugins/gots/talk", "GET")
        self.assertEqual(asyncio.run(charm(req))["status"], 409)

    def test_linked_host_can_use_its_app_address_without_changing_link(self):
        talk.link.save_state(self.home, {"url": "https://old-address.example"})
        answer = asyncio.run(self.start(self.request("host:https://new-address.example")))
        self.assertEqual(answer["status"], 200)
        self.assertEqual(talk.link.load_state(self.home)["url"], "https://old-address.example")
        self.assertEqual(chats.one(self.path, answer["payload"]["chat_id"])["value"]["profileId"],
                         "host:https://new-address.example")

    def test_app_id_uses_the_canonical_host_key(self):
        for raw, expected in (
            ("host:HTTPS://Example.INVALID/", "host:https://example.invalid"),
            ("host:https://Example.INVALID:443/root/V1/", "host:https://example.invalid/root"),
            ("host:http://Example.INVALID:80", "host:http://example.invalid"),
            ("host:https://Example.INVALID:8642/Case", "host:https://example.invalid:8642/Case"),
            ("host:https://[2001:0db8::1]:443/", "host:https://[2001:db8::1]"),
        ):
            with self.subTest(raw=raw):
                answer = asyncio.run(self.start(self.request(raw)))
                self.assertEqual(answer["status"], 200, answer)
                self.assertEqual(chats.one(self.path, answer["payload"]["chat_id"])["value"]["profileId"], expected)
                self.assertEqual(talk._read(self.path, answer["payload"]["session_id"])["bot_id"], expected)

    def test_bad_bot_metadata_is_rejected(self):
        for bot in (None, "not a bot", "host:ftp://example.invalid", "host:https://user:pass@example.invalid", "host:https://[malformed", "host:https://example.invalid/p/sibling"):
            with self.subTest(bot=bot):
                self.assertEqual(asyncio.run(self.start(self.request(bot)))["status"], 400)

    def test_named_profile_call_uses_that_store_and_retains_renamed_id(self):
        named = self.home / "profiles" / "work"
        named.mkdir(parents=True)
        named_path = store.db_path(named)
        # Mirror Hermes's context variable so the actual registered route (not just the
        # validation helper) must enforce a multiplexed request's profile suffix.
        api_server = ModuleType("gateway.platforms.api_server")
        api_server._api_request_profile = ContextVar("api_request_profile", default="work")
        with patch("hermes_constants.get_hermes_home", return_value=str(named)), \
             patch.object(talk.link, "previous_names", return_value=["old-work"]), \
             patch.dict(sys.modules, {"gateway.platforms.api_server": api_server}):
            good = "host:https://example.invalid/p/old-work"
            answer = asyncio.run(self.start(self.request(good)))
            self.assertEqual(answer["status"], 200, answer)
            session = answer["payload"]["session_id"]
            chat = answer["payload"]["chat_id"]
            self.assertEqual(chats.one(named_path, chat)["value"]["profileId"], good)
            self.assertIsNone(chats.one(self.path, chat))
            for bad in ("host:https://example.invalid", "host:https://example.invalid/p/other",
                        "host:https://example.invalid/p/other/v1", "host:https://example.invalid/p/other/"):
                with self.subTest(bad=bad):
                    self.assertEqual(asyncio.run(self.start(self.request(bad)))["status"], 400)
            self.assertEqual(talk._read(named_path, session)["bot_id"], good)
            self.assertEqual(talk.app_bot_id(named_path, good, "work"), good)
            with self.assertRaises(talk.TalkError):
                talk.app_bot_id(named_path, "host:https://example.invalid", "work")
        with self.assertRaises(talk.TalkError):
            talk._read(self.path, session)


if __name__=="__main__":
    unittest.main()
