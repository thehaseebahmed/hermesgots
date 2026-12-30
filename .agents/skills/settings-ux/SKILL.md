---
name: settings-ux
description: Use when designing or reviewing a settings screen in Gots. A row shows the value and the edit happens elsewhere.
category: design
---

# Settings UX

A settings screen in Gots does not edit in place. It shows what a value is and sends the edit
somewhere else. `docs/adr/0055-settings-show-a-value-and-the-edit-drills-in.md` is the decision and
`app/DESIGN.md` is the design.

## Rules

1. A card holds rows. It never holds a text box, a picker or a stepper.
2. A row is a title over the value it holds, or *Not set* (`NOT_SET` in
   `app/src/components/profile-parts.tsx`, which also has `SettingsSection` and `SettingsRow`).
3. A subtitle only where the purpose isn't obvious. No explanatory copy.
4. A switch writes in place. A choice opens a sheet of options. A typed value opens a sheet, with a
   reset to the host's default where one is set (`app/src/components/host-settings.tsx`).
5. A row for a skill or an MCP server opens from its name and switches on its own control
   (`app/src/components/use-row.tsx`).
6. 1024px is the one breakpoint: below it a sheet rises from the bottom, from it a sheet is a centred
   card (`app/src/components/sheets.tsx`).

## Reviewing one

- Does every row show its value, or *Not set*?
- Does any card hold an input? It must not.
- Is the sheet right at 390px and at 1024px, in light and dark?
