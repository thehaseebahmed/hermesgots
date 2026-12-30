# A Gallery canvas may carry recordings

**Amends [ADR 0179](0179-a-canvas-travels-as-one-file.md),
[ADR 0180](0180-the-gallery-installs-what-its-index-pins.md) and
[ADR 0181](0181-a-gallery-update-is-a-version.md)** (2026-12-30).

A Gallery canvas carries no data, because data is what a reader wrote and an export can hold it by
accident: a name, a diary, a balance. The rule also kept out the one thing a page can't draw for
itself. En couleurs teaches French by ear with 577 recorded lines, about 4 MB, and a page is capped at
256 KB. Without them it could only be offered silent.

**A package may name `recordings`, and `data` is still refused.** It is a key of its own rather than a
kind of data let through, so nothing an export writes can pass for it. Each group is an id and its
clips, and a clip is its audio, how long it lasts and where its words start. No other key is taken. The
audio has to be MP3 frames from its first byte to its last, so a tag, where a file keeps a name, a place
or a picture, is refused with everything else that isn't sound. The store's own check holds a package to
the same shape, and the host checks it again (`plugin/recordings.py`), as it does the rest.

**An install stores each group as a document in the canvas's `recordings` collection.** Its page reads
them as it reads any data, under the caps data already has: 256 KB a document, 64 MB a canvas, 9 MB a
package. An update writes the newer package's groups in the same transaction as its page, each over the
one of its name, and leaves every other document alone.

**A package with recordings requires plugin 0.182.0.** An older plugin doesn't know the key and would
install the canvas silent, so the store's check asks for the requirement and an older host doesn't list
the canvas.

## Considered and rejected

- **Letting `data` through where every document looks like sound.** The reader's own voice memos look
  like sound too, and an export with its data would then pass as a store package.
- **Letting an export carry recordings without its data.** A canvas that records its reader could keep
  them in a collection of that name. An export writes what it always did, and an author adds
  `recordings` to the package by hand. With its data switched on, an export holds a canvas's recordings
  as the documents they are.
- **Fetching the sound from the store when it plays.** A canvas's page reaches nothing on the web, and a
  canvas works with no connection.

## Consequences

- What a clip says, and what its group and its clips are called, is still for the owner to look at
  before a merge. The check knows that a clip is sound, not whose voice it is.
- Undo after an update brings the old page back and leaves the newer recordings, as it leaves the data.
- A canvas's `recordings` collection belongs to its publisher. A store page that saves what its reader
  makes keeps it in another.
