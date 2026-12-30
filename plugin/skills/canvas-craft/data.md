# Canvas data

A canvas keeps documents of `{collection, id, doc, at}`. A page reaches them through
`window.canvas.data`:

- `list(collection)` answers the collection's documents as an array (at most 5000; past that, use
  `page`).
- `get(collection, id)` answers the document, or `null` once a sweep of the canvas is complete.
  Before a sweep it throws an error with `code: "partial"`, since the device may not have read that
  document yet.
- `page(collection, {after, limit})` answers `{rows, next, total, partial}`: one page after the
  `after` id, 200 rows when `limit` is omitted and at most 500, fewer when the documents are heavy, so
  go on until `next` is `null` rather than counting rows; `next` starts the next page or is
  `null` at the end, `total` is the collection's count.
- `count(collection)` answers the collection's number of documents.
- `partial(collection)` is true until the device has swept the canvas whole.
- `query({collection, where: [{field, op, value}], order: {field|id, dir}, limit, offset})` asks the
  host to filter, sort and page one collection. `op` is `eq`, `contains`, `prefix`, `gt` or `lt`
  (`contains` and `prefix` compare text); `dir` is `asc` (default) or `desc`; `limit` defaults to
  200 and caps at 500; the answer is `{documents, total}`. A query needs the bot: while it is away,
  read with `page` instead.
- `put(collection, id, doc)` writes a document and `remove(collection, id)` deletes it. With the
  bot away, the write waits on the device and is sent when the bot returns.
- `onChange(listener)` subscribes to changes other devices or a chat make, below.

A canvas holds at most 64 MB of data; one document is at most 256 KB.

The device reads a canvas's data ahead as the page opens, except a heavy collection: one past 4 MB
whose documents average over 32 KB. That one is read from the bot as the page asks. So keep pictures
in a collection of their own, one a document, `get` each as it comes into view, and never `list`
them. Keep what a list draws (a title, a date, a small thumbnail) in another.

## Data that changes while the page is open

A page that shows data someone else can change — you from a chat or a routine, or the same canvas
open on another device — listens for it, so the reader never has to leave and come back:

```js
canvas.data.onChange(async ({ collections }) => {
  if (collections.includes("tasks")) render(await canvas.data.list("tasks"))
})
```

`onChange` is called once the device's copy has the new documents, with the collections that moved,
and returns a function that stops listening. Read again in it; it carries no documents. A page that
doesn't listen is offered a reload instead, which loses whatever the reader was doing.
