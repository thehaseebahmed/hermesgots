# More stays open until Less, and a resting mouse peeks at it

On a desktop, More was remembered as open and yet any press outside it, on a thread or on a pinned
place, closed it. The reader opened it again on every visit. Now only **Less** closes it.

While it is closed, a mouse at rest on More for 300 ms shows the other places in a panel beside the
sidebar, and they go 500 ms after the mouse leaves, or on Escape. A press on More opens it in the sidebar to stay.

Two things keep a hover from getting in the way:

- **It opens from the More row alone.** The mouse crosses the places on its way to Today, so a hover on
  any of them would open the panel on trips to somewhere else.
- **It stands beside the sidebar.** Over Today it would hide what the reader keeps in sight, and a
  short window would cut it off. Opened in the sidebar on a hover, the other places move Today down by over 300 px and
  More itself out from under the pointer, so a press meant to keep them would land on a place.

The tablet's rail and the phone keep closing on an outside press, where More covers what is under it or
takes the page's room.
