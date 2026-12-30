/**
 * The dropdown menu: the redesign's menu panel and its rows, groups, checks, radios, submenu and
 * the way it opens downward, or upward when the foot of the window has no room.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import {
  ArchiveIcon,
  BellOffIcon,
  ChevronDownIcon,
  EllipsisIcon,
  FolderIcon,
  PencilIcon,
  PinIcon,
  Trash2Icon,
} from "lucide-react"
import { useState } from "react"

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu"

const meta = {
  title: "Redesign/Molecules/Dropdown",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const CHIP =
  "inline-flex h-11 items-center gap-1.5 rounded-full bg-muted px-3.5 text-sm font-semibold hover:bg-accent"
const ICON_BUTTON =
  "inline-flex size-11 items-center justify-center rounded-full bg-muted hover:bg-accent"

/** The Project selector's menu: one project picked, and the way to the Projects gallery. */
export const ProjectMenu: Story = {
  name: "Project selector",
  render: () => {
    function Demo() {
      const [project, setProject] = useState("gots")
      return (
        <DropdownMenu defaultOpen>
          <DropdownMenuTrigger className={CHIP}>
            <FolderIcon aria-hidden className="size-4 text-muted-foreground" />
            {project === "gots" ? "Gots" : project === "website" ? "Website" : "Homelab"}
            <ChevronDownIcon aria-hidden className="size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuRadioGroup value={project} onValueChange={setProject}>
              <DropdownMenuLabel>Projects</DropdownMenuLabel>
              <DropdownMenuRadioItem value="gots">
                <FolderIcon />
                Gots
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="website">
                <FolderIcon />
                Website
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="homelab">
                <FolderIcon />
                Homelab
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem>
              <FolderIcon />
              Open Projects
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )
    }
    return <Demo />
  },
}

/** A thread's options: icons, a destructive Delete, and 44px rows. */
export const Actions: Story = {
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger className={ICON_BUTTON} aria-label="Thread options">
        <EllipsisIcon aria-hidden className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Car insurance renewal</DropdownMenuLabel>
          <DropdownMenuItem>
            <PinIcon />
            Pin
          </DropdownMenuItem>
          <DropdownMenuItem>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem>
            <BellOffIcon />
            Mute notifications
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem>
          <ArchiveIcon />
          Archive
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive">
          <Trash2Icon />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
}

/** Checkbox and radio rows: the tick sits at the row's end, in the accent colour. */
export const ChecksAndRadios: Story = {
  name: "Checks and radios",
  render: () => {
    function Demo() {
      const [archived, setArchived] = useState(true)
      const [pinned, setPinned] = useState(false)
      const [sort, setSort] = useState("updated")
      return (
        <DropdownMenu defaultOpen>
          <DropdownMenuTrigger className={CHIP}>
            View
            <ChevronDownIcon aria-hidden className="size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuCheckboxItem checked={archived} onCheckedChange={setArchived}>
                Show archived
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem checked={pinned} onCheckedChange={setPinned}>
                Pinned only
              </DropdownMenuCheckboxItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
              <DropdownMenuLabel>Sort by</DropdownMenuLabel>
              <DropdownMenuRadioItem value="updated">Updated</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="stars">Most stars</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )
    }
    return <Demo />
  },
}

/** A submenu opens beside its row. */
export const Submenu: Story = {
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger className={CHIP}>
        Gots
        <ChevronDownIcon aria-hidden className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuItem>
          <PinIcon />
          Pin
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <FolderIcon />
            Open in project
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem>Gots</DropdownMenuItem>
            <DropdownMenuItem>Website</DropdownMenuItem>
            <DropdownMenuItem>Homelab</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
}

/** Near the foot of the window the menu rises above its trigger instead of dropping below it. */
export const Dropup: Story = {
  name: "Opens upward near the foot",
  render: () => (
    <div className="flex h-[calc(100vh-2.5rem)] flex-col items-start justify-end">
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger className={CHIP}>
          <FolderIcon aria-hidden className="size-4 text-muted-foreground" />
          Gots
          <ChevronDownIcon aria-hidden className="size-4 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value="gots">
            <DropdownMenuLabel>Projects</DropdownMenuLabel>
            <DropdownMenuRadioItem value="gots">
              <FolderIcon />
              Gots
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="website">
              <FolderIcon />
              Website
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="homelab">
              <FolderIcon />
              Homelab
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ),
}
