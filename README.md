# Seat planner

Coditas seating for Nyati Tech Park 1 and 2, at https://seat-planner.coditas.net

- Anyone with a `@coditas.com` address signs in with a code sent by email. Everyone who signs in can view seats.
- "Sign in with Potato" appears once `POTATO_CLIENT_ID` and `POTATO_CLIENT_SECRET` are set on Coditas Lab. The client's redirect address is `https://seat-planner.coditas.net/auth/callback`.
- Admins (the `ADMIN_EMAIL` setting on Coditas Lab, comma-separated) can change seats and choose who else can, from the round account button.
- No AI is used. The seat finder reads requests with the rules in `public/suggest.js`.

## Layout

- `public/`: the page. `scene.js` draws the 3D floor, `layout.js` holds the floor plans, `lab.js` connects the page to the server.
- `server/`: the API, sign-in and database. `migrate.js` runs on every deploy.
- `lab.yml`: how Coditas Lab builds and runs it. A push to `main` deploys.

## Seating data

Seats live only in the app's database, which is kept between deploys. The seating was imported on the first deploy, on 28 December 2026. Never commit names.

## Run it on your machine

Needs Node 22 and an empty Postgres 16 database.

```sh
npm ci
export DATABASE_URL=postgres://user:password@localhost:5432/seats ADMIN_EMAIL=you@coditas.com
npm run migrate && npm start
```

The sign-in code is printed in the terminal. `npm test` clears the database it is pointed at, so give it a throwaway one.
