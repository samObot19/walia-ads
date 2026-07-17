# walia-ads

A Telegram bot (NestJS + TypeScript + Telegraf + TypeORM/PostgreSQL) that lets
users register their Telegram channel, earn a reward for it, refer other
users for a reward, and request manual withdrawals that admins approve or
reject.

## What it does

- Every Telegram user that runs the bot gets a permanent account keyed by
  their Telegram user ID, with a `wallet_balance` (spendable) and a
  `total_earned` (lifetime, used for the leaderboard) balance.
- Users earn in two ways:
  1. **Register a channel** — the user submits the channel's `@username`.
     The bot verifies the channel exists, that the bot is an Admin of that
     channel, and that the member count strictly exceeds `MIN_MEMBERS`.
     On success the channel is stored and `REWARD_PER_CHANNEL` is credited.
  2. **Referrals** — every user gets a unique referral link
     `https://t.me/<bot>?start=<promo_code>`. When someone new starts the
     bot via that link, the referrer is credited `REWARD_PER_REFERRAL`,
     once, on the invitee's first `/start`. Self-referrals are ignored.
- Users can withdraw. A withdrawal request holds funds immediately (they
  come out of `wallet_balance`), notifies every admin in `ADMIN_IDS` with
  inline Approve/Reject buttons, and finalizes only when an admin decides.
  Rejections refund the held amount. `total_earned` is never touched by
  withdrawals — only by reward credits.
- Admins have a small dashboard, paginated user list, single-user detail,
  and a `/proof` command that sends payout proof (text or a photo forwarded
  from a photo message) to the withdrawing user.

## What it does *not* do

- It does **not** move real money. Payouts are done off-platform; the
  `/proof` command is how admins tell the user "your payout is done".
- It does not schedule anything. No cron, no periodic checks.
- No long-polling — the bot runs as an HTTP server and receives updates via
  Telegram webhook. You need a public HTTPS endpoint.

## Requirements

- Node.js 20+
- PostgreSQL 13+
- A Telegram bot token from [@BotFather](https://t.me/BotFather)
- A publicly reachable HTTPS URL for the Telegram webhook (a real domain +
  TLS cert, a reverse proxy with TLS, or a tunnel such as `ngrok` /
  `cloudflared` for development). Telegram will only POST to `https://`.

## 1. Create the bot with BotFather

1. In Telegram, chat with `@BotFather` and run `/newbot`.
2. Pick a name and a `@username`.
3. Copy the token BotFather gives you — this is your `BOT_TOKEN`.
4. Enable groups/channels admin abilities (optional but keep the default
   privacy settings; the bot only needs to be added as an admin of user
   channels to verify them).

## 2. Set up the database

Create a Postgres database and record the connection URL:

```bash
createdb walia_ads
# DATABASE_URL=postgres://postgres:postgres@localhost:5432/walia_ads
```

## 3. Configure environment

```bash
cp .env.example .env
# then edit .env and fill in real values for BOT_TOKEN, DATABASE_URL, ADMIN_IDS, etc.
```

All variables are documented in `.env.example`. `ADMIN_IDS` is a
comma-separated list of Telegram numeric user IDs — get yours from any
"userinfobot" or by inspecting `ctx.from.id` in a first run.

### Webhook variables

- `WEBHOOK_URL` — public HTTPS base URL, e.g. `https://bot.example.com`
  (no trailing slash). Telegram will POST updates to
  `WEBHOOK_URL + WEBHOOK_PATH`.
- `WEBHOOK_PATH` — path Telegram POSTs to, e.g. `/telegram/webhook`.
- `WEBHOOK_SECRET_TOKEN` — optional shared secret. If set, Telegram sends
  it back in the `X-Telegram-Bot-Api-Secret-Token` header and the bot
  rejects requests missing/mismatching it. Strongly recommended in
  production.
- `PORT` — local HTTP port the Nest server binds to (behind your TLS
  terminator).

### Local development with a tunnel

Telegram won't POST to `http://localhost`. For dev, expose the local port
via an HTTPS tunnel:

```bash
# in one shell
ngrok http 3000
# then copy the https URL and set WEBHOOK_URL=<the ngrok https URL> in .env
```

On startup the bot calls `setWebhook` itself using `WEBHOOK_URL` +
`WEBHOOK_PATH`, so you don't need to hit Telegram's API manually.

## 4. Install and run migrations

```bash
npm install

# apply all pending migrations (equivalent to `alembic upgrade head`)
npm run migration:run
```

Migration commands:

| Command                     | Purpose                                                     |
| --------------------------- | ----------------------------------------------------------- |
| `npm run migration:run`     | Apply all pending migrations                                |
| `npm run migration:revert`  | Roll back the most recent migration                         |
| `npm run migration:generate src/database/migrations/AddThing` | Generate from entity diff |
| `npm run migration:create   src/database/migrations/AddThing` | Blank migration file      |

`synchronize` is off everywhere. Every schema change is a migration file
with explicit `up()` and `down()`.

## 5. Start the bot

Development (watch mode):

```bash
npm run start:dev
```

Production:

```bash
npm run build
npm run start:prod
```

The bot boots as an HTTP server on `PORT`, registers its webhook with
Telegram (`WEBHOOK_URL + WEBHOOK_PATH`), and stays running. Ctrl+C to stop.

Sanity-check the current webhook state from Telegram:

```bash
curl "https://api.telegram.org/bot$BOT_TOKEN/getWebhookInfo"
```

## Bot commands

### Everyone

| Command / button        | What it does                                       |
| ----------------------- | -------------------------------------------------- |
| `/start`                | Creates your account, captures referral if any     |
| `📢 Register Channel` / `/register` | Multi-step: enter channel `@username`, bot verifies |
| `💰 Wallet` / `/wallet`             | Shows balance, total earned, invited count, referral link |
| `💸 Withdraw` / `/withdraw`         | Multi-step: enter amount, creates a pending request |
| `/leaderboard`          | Top N earners (ranked by lifetime `total_earned`)  |

### Admin only (users in `ADMIN_IDS`)

| Command                             | What it does                                        |
| ----------------------------------- | --------------------------------------------------- |
| `/admin`                            | Dashboard + list of admin commands                  |
| `/users [page]`                     | Paginated user list with per-user channel counts    |
| `/user <telegram_id>`               | Full user detail incl. every registered channel     |
| `/proof <withdrawal_id> <text>`     | Send text proof to the withdrawing user             |
| Reply to a photo with `/proof <id>` | Forward that photo (with a caption) as proof        |
| Inline **Approve / Reject** buttons | Attached to every withdrawal notification           |

Non-admin users are silently ignored if they try admin commands or buttons.

## Architecture

```
src/
  main.ts                                # NestFactory (Express) + registers bot webhook
  app.module.ts                          # wires Config, TypeORM, feature modules
  config/configuration.ts                # typed env loader (throws on missing required)
  database/
    data-source.ts                       # DataSource for both app + migration CLI
    entities/{user,channel,withdrawal}.entity.ts
    migrations/1721260800000-InitialSchema.ts
  users/       users.module.ts + users.service.ts
  channels/    channels.module.ts + channels.service.ts
  withdrawals/ withdrawals.module.ts + withdrawals.service.ts
  admin/       admin.module.ts + admin.service.ts
  telegram/
    telegram.module.ts                   # TelegrafModule.forRootAsync + session()
    bot.service.ts                       # @Update() — all handlers, injects services
    keyboards.ts                         # reply + inline keyboards
    telegram-utils.ts                    # @username validation, safeSend
    scenes/
      register-channel.scene.ts          # @Wizard multi-step: ask @username → verify → credit
      withdraw.scene.ts                  # @Wizard multi-step: show balance → amount → hold + notify
```

All business logic (balance math, validation, DB access, admin/referral
credit) lives in the services under `users/`, `channels/`, `withdrawals/`,
and `admin/`. The Telegraf-facing code in `telegram/` only handles input
parsing and reply formatting.

## Edge cases handled

- Self-referral via own promo code is ignored.
- Referral credit is only given on the *first* `/start` (i.e. only on
  first-ever account creation with a payload).
- Channel registration hits the Telegram API to verify: chat type is
  `channel`, bot is `administrator` or `creator`, and member count strictly
  exceeds `MIN_MEMBERS` — never trust user input for counts.
- Withdrawal amount is validated against `MIN_WITHDRAWAL` and the current
  balance. The balance decrement is done atomically with a conditional
  `UPDATE ... WHERE wallet_balance >= :amount` so overlapping withdrawals
  cannot double-spend.
- `total_earned` is only ever incremented by reward credits; withdrawals
  don't decrease it, so leaderboard rank isn't affected by cashing out.
- Admin notifications and user notifications use `safeSend` — a
  send failing (blocked bot, unknown chat) is logged but never crashes the
  handler.

## License

Private / unlicensed — set your own.
