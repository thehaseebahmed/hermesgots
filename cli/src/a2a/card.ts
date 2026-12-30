import { CLI_VERSION } from "../model/types.ts"

export interface CardInput {
  profile: string
  displayName: string
  agent: string
  /** The origin the caller dialled, never a configured one: a peer calls an interface on that origin. */
  origin: string
  /** True once `message/stream` answers, from the step that lands it. */
  streaming?: boolean
  /** True once a push config is honoured, from the step that lands it. */
  pushNotifications?: boolean
}

/**
 * The A2A v1.0 agent card: what a caller reads before it sends anything. It names the profile this
 * host speaks for and the JSON-RPC interface it answers on, and it carries no secret.
 */
export function cardFor(input: CardInput) {
  const base = `${input.origin}/p/${input.profile}`
  return {
    name: input.displayName,
    description: `A Gots CLI host: ${input.displayName} runs ${input.agent} on this machine, for the Gots app and for A2A peers.`,
    url: base,
    version: CLI_VERSION,
    provider: { organization: "Gots", url: "https://hermesgots.dev" },
    supportedInterfaces: [
      {
        url: `${base}/a2a`,
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ],
    capabilities: {
      streaming: input.streaming === true,
      pushNotifications: input.pushNotifications === true,
      stateTransitionHistory: false,
      extendedAgentCard: false,
    },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: [
      {
        id: "code",
        name: `${input.displayName} on this machine`,
        description:
          "Read and edit the project this host was given, and answer with what it did. One task runs at a time.",
        tags: ["code", "files", "local"],
        examples: ["Which tests cover the link route?", "Add the flag this command is missing."],
      },
    ],
    securitySchemes: {
      bearer: {
        httpAuthSecurityScheme: {
          scheme: "Bearer",
          bearerFormat: "opaque",
          description: "The peer token `gots a2a token` printed once.",
        },
      },
    },
    security: [{ bearer: [] }],
  }
}
