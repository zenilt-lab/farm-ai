# WhatsApp sign-in codes

Sends the 6-digit code when a farmer signs in with WhatsApp. It runs [OpenWA-OTP](https://github.com/UmangSattawan/OpenWA-OTP) by Umang Sattawan (MIT licence), pinned to one commit that was read before use.

`start.mjs` adds what a free host needs:

- **Files survive a restart.** The WhatsApp connection is saved in the FARM AI database, encrypted here first (AES-256-GCM). The server cannot read it.
- **No keys to copy.** The gateway proves itself to the server with a token. The server knows only the hash of that token (`WHATSAPP_GATEWAY_HASH`).
- **One copy at a time.** When a new copy starts, the old one steps aside, so they do not push each other off WhatsApp.

The app shows WhatsApp sign-in only while a WhatsApp number is connected. Otherwise farmers see the password screen.

## Settings

| Name | What it is |
|---|---|
| `GATEWAY_SECRET` | Long random text. A new one needs a new `WHATSAPP_GATEWAY_HASH` and connecting the number again. |
| `ADMIN_PASSWORD` | For the dashboard. Without it the dashboard would be open to everybody, so the gateway does not start. |
| `FARM_API` | Address of the FARM AI API, ending in `/api/v1`. |

## Connect a number

1. Use a spare WhatsApp number, never your own main one. This is not WhatsApp's official way, and WhatsApp can ban the number.
2. Open the gateway address, sign in with `ADMIN_PASSWORD`, and add a sender with that number. An 8-digit code appears.
3. On that phone: WhatsApp → Linked devices → Link a device → Link with phone number instead → type the code.
4. Open WhatsApp on that phone at least once every two weeks, or WhatsApp disconnects it.

## The official way

Set `WHATSAPP_PROVIDER=meta` with `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_TEMPLATE_NAME`. It needs a Meta business account and costs a little for each code. Nothing changes in the app.
