# Reach your host from anywhere

Your bots live on your host, so your phone needs a way to find it. This page helps you pick one and set it up.

## Pick a way

| You want to | Use | Works with |
| --- | --- | --- |
| Use Gots anywhere, on your own devices | **Tailscale** (our pick) | Web, Android, Mac |
| Use Gots on the host itself | `http://localhost:8642` | Mac app, most desktop browsers |
| Use a public web address you own | **A tunnel**, such as Cloudflare Tunnel | Web, Android, Mac |
| Stay on your home network only | The host's own address | Android app only |

## Why it has to be HTTPS

The web version of Gots opens over HTTPS, the encrypted kind of web address. Browsers don't let a page like that talk to a plain `http://` address, except on the same computer. So a plain address looks right, and every request still fails. Tailscale and tunnels give you an `https://` address and look after the certificate for you.

## Tailscale

Tailscale puts your own devices in a private network. Nobody outside it can open your host's address.

1. Install [Tailscale](https://tailscale.com/download) on the host and on each device you use Gots on. Sign in to the same account on all of them.
2. On the host, run:

   ```bash
   tailscale serve --bg 8642
   ```

3. Copy the `https://…ts.net` address it prints. To see it again, run `tailscale serve status`.

**Check it worked.** Open the address in your phone's browser. A short error, such as "not found" or "unauthorized", is good news: it means Hermes answered. A page that never loads means Tailscale is off on one of the two devices, or Hermes isn't running.

To stop sharing, run `tailscale serve --https=443 off`.

> [!TIP]
> `tailscale: command not found` on a Mac? Open the Tailscale app's settings and install its command line tool from there.

### Sign in with Hermes over Tailscale

To link a device with your Hermes login instead of the key, it also has to reach Hermes' web interface, which listens on another door, `9120`. This needs Hermes 1.0 or newer. On the host, run:

```bash
tailscale serve --bg --https=8443 9120
hermes config set webapp.enabled true
hermes config set webapp.public_url https://my-computer.tail1234.ts.net:8443
hermes webapp password
hermes gateway restart
hermes gots link
```

Use your own address in the third line, with `:8443` at the end. Skip `hermes webapp password` if you have a password. After a new one, restart the gateway. Then [sign in from Gots](bots-and-hosts.md#sign-in-with-hermes).

To stop sharing, run `tailscale serve --https=8443 off`.

> [!WARNING]
> Anyone who can sign in to Hermes' web interface can use your bots and a terminal on your host. Pick a strong password.

## A tunnel

A tunnel gives your host a public address, such as `https://bots.example.com`. That's handy when you can't install Tailscale on a device. It also means anyone can knock on the door, and only your key keeps them out. Add your tunnel's own login in front only if it lets the app's requests through, since the app can't fill in a login page.

Point the tunnel at `http://localhost:8642`. Your tunnel's own guide has the steps: [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/).

## Your home network only

The Android app can use a plain address like `http://192.168.1.20:8642`. Hermes only listens to its own computer by default, so open it to your network first. On the host, run:

```bash
hermes config set API_SERVER_HOST 0.0.0.0
hermes gateway restart
```

To close it again, run `hermes config unset API_SERVER_HOST` and restart.

> [!WARNING]
> Everything you send, your key included, crosses that network unencrypted. Do this only on a network you trust, and never on public Wi-Fi.

## Tell Gots the address

Link again whenever the address changes:

```bash
hermes gots link --url https://your-new-address
hermes gateway restart
```

Then open **Settings › Hosts › Link a host** in the app, and enter the new address and key. `hermes gots status` shows the address you saved last.

## Using your own copy of the web app?

Your host only answers websites it knows. It already knows the official ones. Add yours with `--origin`, once for each address:

```bash
hermes gots link --url https://your-host --origin https://gots.example.com
```

Write the address exactly as the browser shows it, with `https://` and with no slash at the end.
