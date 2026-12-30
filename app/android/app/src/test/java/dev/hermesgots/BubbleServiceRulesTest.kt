package dev.hermesgots

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BubbleServiceRulesTest {

    @Test
    fun everyStartSyncsTheKeyboardAndWatches() {
        for (action in listOf(BubbleRules.Action.Start, BubbleRules.Action.Refresh, BubbleRules.Action.Boot)) {
            val plan = BubbleRules.plan(action)
            assertTrue("$action syncs the keyboard", plan.syncKeyboard)
            assertTrue("$action watches the grants", plan.watch)
            assertTrue("$action announces", plan.announce)
        }
        assertFalse(BubbleRules.plan(BubbleRules.Action.Stop).watch)
    }

    @Test
    fun onlyARefreshRedraws() {
        assertTrue(BubbleRules.plan(BubbleRules.Action.Refresh).draw)
        assertFalse(BubbleRules.plan(BubbleRules.Action.Start).draw)
        assertFalse(BubbleRules.plan(BubbleRules.Action.Boot).draw)
    }

    @Test
    fun onlyTheVisibleStartsAskForTheMicrophone() {
        assertTrue(BubbleRules.plan(BubbleRules.Action.Start).microphone)
        assertTrue(BubbleRules.plan(BubbleRules.Action.Refresh).microphone)
        assertFalse(BubbleRules.plan(BubbleRules.Action.Boot).microphone)
    }

    @Test
    fun onlyTheUsersOffActionClearsTheSwitch() {
        assertTrue(BubbleRules.clearsEnabled(BubbleRules.Action.Stop))
        assertFalse(BubbleRules.clearsEnabled(BubbleRules.Action.Start))
        assertFalse(BubbleRules.clearsEnabled(BubbleRules.Action.Refresh))
        assertFalse(BubbleRules.clearsEnabled(BubbleRules.Action.Boot))
    }

    @Test
    fun bootRestoresOnlyWhenTheSwitchIsOnAndOverlayIsAllowed() {
        assertTrue(BubbleRules.restoresAtBoot(enabled = true, overlay = true))
        assertFalse(BubbleRules.restoresAtBoot(enabled = false, overlay = true))
        assertFalse(BubbleRules.restoresAtBoot(enabled = true, overlay = false))
    }

    @Test
    fun backgroundRecoveryNeedsTheSwitchAndOverlayAndAStoppedService() {
        assertTrue(BubbleRules.recoversInBackground(enabled = true, overlay = true, running = false))
        assertFalse(BubbleRules.recoversInBackground(enabled = false, overlay = true, running = false))
        assertFalse(BubbleRules.recoversInBackground(enabled = true, overlay = false, running = false))
        assertFalse(BubbleRules.recoversInBackground(enabled = true, overlay = true, running = true))
    }

    @Test
    fun reconcileNeedsEveryGrantAndAStoppedService() {
        assertTrue(
            BubbleRules.reconciles(
                enabled = true,
                overlay = true,
                accessibility = true,
                microphone = true,
                running = false,
            ),
        )
        assertFalse(
            BubbleRules.reconciles(
                enabled = true,
                overlay = true,
                accessibility = false,
                microphone = true,
                running = false,
            ),
        )
        assertFalse(
            BubbleRules.reconciles(
                enabled = true,
                overlay = true,
                accessibility = true,
                microphone = true,
                running = true,
            ),
        )
    }

    @Test
    fun aTakeAfterABootStartAsksForTheMicrophoneType() {
        assertTrue(BubbleRules.takeNeedsMicrophone(microphoneReady = false))
        assertFalse(BubbleRules.takeNeedsMicrophone(microphoneReady = true))
    }
}
