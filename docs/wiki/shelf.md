# Shelf

Save a page, video, podcast, file or note once. Your bot reads it, sums it up, and can answer questions from it later.

<img src="images/shelf.png" width="280" alt="The Shelf, with a pick for the time you have and a list of saved things">

## Save something

- **In Gots:** open **Shelf**, tap **Save** and paste a link or write a note. **Upload** takes a file.
- **From another Android app:** tap **Share**, choose Gots, then **Save to Shelf**.
- **In a chat:** say "save this to my shelf".

## Use it

- **Got some time?** Tap how long you have, and Shelf picks one unread thing that fits.
- **Read:** each item has a summary, the main points, and parts with a reading time.
- **Ask:** "What did that article say about batteries?" The answer names what it used.

One shelf belongs to a host, and every bot on that host shares it. So a bot can look at what you saved when you ask it something.

## Good to know

- **Search looks for words, not meaning.** If nothing turns up, try the words the page would use.
- **Videos and podcasts** are read from their captions. Without captions, only the page around them is read.
- **PDFs** need a small helper on the host, called `pypdf`. If a PDF can't be read, ask your bot: "Install pypdf so you can read PDFs."
- **A page behind a sign-in** can't be read. Paste its text instead, or keep only the link.
- Shelf needs plugin 0.155 or newer. See [Updating](updating.md).
