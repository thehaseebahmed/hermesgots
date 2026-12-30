/** Host STT coach spotlights only the actual editable key, and never hijacks provider controls. */
import assert from "node:assert/strict"
import test from "node:test"

import { KeySheet, ProviderRows } from "@/components/providers-page"
import { click, find, mount, until } from "./component-kit"

test("saved-key coaching anchors the password input and uses neutral in-flow guide controls", async () => {
  let reused = 0
  let saved = 0
  await mount(
    <KeySheet
      row={{ title: "OpenAI", value: "…1234" }}
      keySet
      env="OPENAI_API_KEY"
      addressEnv="OPENAI_BASE_URL"
      address=""
      onClose={() => undefined}
      onSave={async () => {
        saved++
      }}
      guide={{ onClose: () => undefined, onUseExisting: () => reused++ }}
    />,
    async () => {
      const field = find('input[type="password"]')
      assert.ok(field)
      assert.equal(field.getAttribute("data-setup-anchor"), "host-stt-provider-key")
      assert.equal(field.closest("label")?.hasAttribute("data-setup-anchor"), false)
      const slot = find('[data-setup-tip-slot="host-stt-provider-key"]')
      assert.ok(slot)
      assert.equal(slot.previousElementSibling, field.closest("label"))
      assert.equal(slot.nextElementSibling?.querySelector("input")?.getAttribute("type"), "url")
      await until(
        () => slot.textContent?.includes("A key is already set") === true,
        "key tip is below actual input",
      )
      const useSaved = [...slot.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Use saved key"),
      )
      assert.ok(useSaved)
      assert.equal(useSaved.getAttribute("data-slot"), "button")
      assert.match(useSaved.className, /bg-secondary/)
      assert.doesNotMatch(useSaved.className, /bg-primary/)
      assert.ok(useSaved.classList.contains("h-10"), "standard large app Button height")
      assert.ok(useSaved.classList.contains("px-4"), "standard large app Button padding")
      assert.ok(!useSaved.classList.contains("flex-1"), "the button does not invent a width")
      await click(useSaved)
      assert.equal(reused, 1)
      assert.equal(saved, 0)
    },
  )
})

test("ordinary key editor has no setup anchor or guide slot", async () => {
  await mount(
    <KeySheet
      row={{ title: "OpenAI", value: "…1234" }}
      keySet
      env="OPENAI_API_KEY"
      addressEnv=""
      address=""
      onClose={() => undefined}
      onSave={async () => {}}
    />,
    async () => {
      assert.ok(find('input[type="password"]'))
      assert.equal(find("[data-setup-anchor]"), null)
      assert.equal(find("[data-setup-tip-slot]"), null)
      assert.match(document.body.textContent ?? "", /Key …1234/)
    },
  )
})

test("provider-list anchor includes its own heading and speech services, not other providers", async () => {
  let opened = ""
  await mount(
    <ProviderRows
      guideSlot
      rows={{
        providers: [{ target: "openai", title: "OpenAI models", purpose: "", value: "" }],
        stt: [
          {
            target: "stt:groq",
            title: "Groq",
            value: "",
            keySet: false,
            purpose: "GROQ_API_KEY",
            env: "GROQ_API_KEY",
            addressEnv: "",
            address: "",
            configured: false,
            line: "",
          },
        ],
        endpoints: [{ target: "own", title: "Own endpoint", purpose: "", value: "" }],
      }}
      onOpen={(target) => {
        opened = target
      }}
    />,
    async () => {
      const section = find('[data-setup-anchor="host-stt-provider-list"]')
      assert.equal(section?.tagName, "SECTION")
      assert.match(section?.textContent ?? "", /Speech-to-text providers/)
      assert.match(section?.textContent ?? "", /Groq/)
      assert.doesNotMatch(section?.textContent ?? "", /OpenAI models/)
      const slot = find('[data-setup-tip-slot="host-stt-provider-list"]')
      assert.equal(
        slot?.previousElementSibling,
        section,
        "the coach follows the actual provider section",
      )
      assert.match(
        slot?.nextElementSibling?.textContent ?? "",
        /Own endpoint/,
        "the coach precedes later groups",
      )
      assert.ok(slot?.classList.contains("pb-4"), "the coach reserves bottom breathing room")
      const row = [...section!.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Groq"),
      )
      assert.ok(row)
      await click(row)
      assert.equal(opened, "stt:groq")
    },
  )
})
