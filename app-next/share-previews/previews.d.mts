export interface SharePreview {
  title: string
  description: string
  heading: string
  line: string
  bot: string
}

/** Keyed by the shareable types, which `scripts/test-share.tsx` holds to `SHAREABLE`. */
export declare const SHARE_PREVIEWS: Record<string, SharePreview>

export declare const DEFAULT_PREVIEW: SharePreview
