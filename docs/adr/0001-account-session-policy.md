# The account session ends only on Identity's word

Identity revokes a refresh token as it spends it, and the app can reach a refresh from more than one
call site in the same tick — two synced documents read side by side both trade the same token. The
second trade is answered with a rejected token, which used to be read as the end of the session: the
store was cleared and the sign-in gate appeared minutes after the screen went off, with a silent
GitHub round trip bringing the user straight back. So the Android app now trades one token at a time,
re-reads the store before believing a rejection, and keeps the session on anything that isn't
Identity's verdict about the stored token itself — a 5xx, a 429, a lost reply. The same reading
applies to the sync function, which answers 5xx rather than 401 when it couldn't check a Bearer
token, and to both clients' load: a check that fails leaves the session standing on what the stored
token already names instead of showing the gate. Whose store that is differs — `memento-identity` in
localStorage on Android, the token cookie `@netlify/identity` keeps in the browser — and so does who
clears it: the app clears its own only on Identity's word, while the browser's client deletes its
cookie itself whenever it can't turn it into an account, and a cookie that expired or was cleared by
hand goes the same way. So the browser reads its store *after* the call rather than standing on a
snapshot: a cookie still there is stood on, and an empty one leaves nothing to stand on, whatever
emptied it — the credentials are gone and that sign-in is real. Two clears of
the store stay, both Identity's own word: the token it refuses on a trade, and a 401 on `/user` for
the access token a trade has just issued — nobody else traded that token, so the session really has
ended.

**Amended: the browser restores its session from the saved one across browser restarts.** The
browser's `nf_jwt` and `nf_refresh` cookies are session cookies, so closing the browser loses them
while the saved session `@netlify/identity` keeps in localStorage remains. On load, when `nf_jwt`
is absent, the app writes both cookies back from that saved session, and the checks above decide
whether the session stands. This replaces the earlier reading that a cookie cleared by hand leaves
nothing to stand on: a cleared cookie is restored while the saved session names its tokens.
Sign-out clears both the cookies and the saved session, so a signed-out browser restores nothing.
