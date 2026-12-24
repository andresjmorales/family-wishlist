<img src="public/icon-192.png" width="96" alt="">

# Hushlist

One place for everyone's wishlists, instead of a pile of docs and a group chat for every combination of people.

![Someone's page: their list, who's getting what, and a chat without them](docs/screenshot.png)

*(Everyone in the screenshot is made up.)*

## What it does

- **No accounts.** Your family opens a private link and taps their name. Anyone can add a PIN.
- **Surprises stay surprises.** You never see who claimed things on your own list, or that anyone has. If you remove something that's already been bought, the buyer is told and you aren't. Removed gifts can be put back for 30 days.
- **Make your list in the app, or paste one from a Google Doc.** Links, notes and options come along, and prices and pictures are filled in when the shop shares them. When it doesn't, paste a picture or choose a photo. Notes at the top cover the rest, like sizes.
- **Options and gift cards.** List a few you'd be happy with and say whether you want one or more. Gift cards have their own form, and several people can give one.
- **"Sans" chats.** Every person's page has a chat beside it that everyone *except* them can read. Leave out two people, or message someone directly.
- **Go in together.** Ask specific people, or let anyone join.
- **Gift groups.** Couples and households can claim gifts as one, keep private ideas, and be given shared gifts. Siblings, or any other group, can claim as one too, and still settle up with whoever paid. You can be in several, and still give on your own.
- **Claim for someone else** when they've told you what they're getting but won't be putting it in themselves.
- **The store.** Bought too much? Put it out, and someone else can take it over as their gift. It keeps track of who still owes whom.
- **Events.** Christmas, a birthday, anything with gifts, and more than one at once. Afterwards an organizer wraps it up: what was given leaves the wishlists, and the rest carries over to the next one.
- **Settling up.** Say who paid and what it really came to, and it adds up who owes whom.
- **Surprises that aren't on a list**, visible to everyone else, only to you and your partner, or only to you.
- **In person, shipped ahead, or card now and ship later.** Print a card for the day when the gift comes afterwards. Gift plans lists what still has to ship, with addresses and when people would like it delivered.
- **On your phone.** Install it from the browser and turn on notifications. They never name a gift or quote a message, in case someone sees your screen. On iPhones and iPads, add it to the Home Screen first.

## Put it online

You need a Postgres database and somewhere to run Next.js. Both have free plans that are plenty for a family.

1. **Database.** Create a project at [neon.com](https://neon.com) and copy its connection string (the pooled one).
2. **Site.** Import this repository at [vercel.com/new](https://vercel.com/new) and, before deploying, add two environment variables, for Production only:
   - `DATABASE_URL`: the connection string
   - `SETUP_CODE`: any password you like. It's needed to start a new family, so strangers can't use your copy.
3. **Deploy.** Tables are created during the build. After that, every change to `main` goes live by itself. Other branches don't get a preview copy, so unfinished work can't touch your real data.
4. Open the site, start your family, and send everyone the link from the **Family** page.

**Using Supabase instead?** Use the "Transaction pooler" connection string as `DATABASE_URL`. Everything lives in its own `wishlist` schema, so it can share a project with another app and isn't exposed through Supabase's data API. Free Supabase projects pause after a quiet week, which is why Neon is suggested here.

## How private is it?

- The invite link is the key to the whole family, addresses included. Share it like a house key. An organizer can replace it at any time; people already in stay in.
- Wrapping up an event shows people which of their wishes were taken, though never by whom. It can't be done before the event's date.
- Without a PIN, anyone with the link can open the app as you. That's fine for most families. Set one if yours has a peeker, or have an organizer require them for everyone. Organizers always need one.
- Whoever runs the site can read the database, chats included.
- Notifications travel through Google's, Apple's, Mozilla's or Microsoft's push services, encrypted. When you add a link, the site visits that page to read its name, price and picture. Pictures load straight from the shop, which isn't told what page you're on. Pictures you add yourself are shrunk in your browser, which also drops details like where a photo was taken, and kept in your database.
- This repository holds only code. Names, lists and addresses exist only in your database, and `.env` files are ignored by git.

## If the only organizer forgets their PIN

Another organizer can clear it from Settings, so it's worth having two. Otherwise, whoever runs the site can run this in the database's SQL editor, with the right names filled in:

```sql
update wishlist.members set pin_hash = null
where name = 'Olive' and family_id = (select id from wishlist.families where name = 'The Juniper family');
```

They'll be asked for a new one when they next open the app.

## Run it locally

```sh
npm install
cp .env.example .env.local   # point DATABASE_URL at any Postgres
npm run db:migrate
npm run dev
npm run db:demo              # optional: a made-up family to click around in
```

Tests need an empty database: `TEST_DATABASE_URL=postgres://… npm test`

The rules about who can see what are in [`src/server/visibility.ts`](src/server/visibility.ts), and [`tests/family.test.ts`](tests/family.test.ts) checks them. If you change one, change the other.

## License

[MIT](LICENSE)
