# The Reading Room

A private library for your PDF books, styled like an old English library. It has mahogany panelling, a green leather desk, gilt and brass trim, and parchment pages.

- **Upload PDFs** with the button or by dragging them anywhere on the shelves. Files are stored in Supabase Storage.
- **Remembers your place.** The last page you read is saved to Supabase as you turn pages, so you can pick up where you left off on any device.
- **Page flips.** Wide screens show a two-page spread with a 3D page-turn animation. Narrow screens show one page at a time. You can turn pages with the arrow keys, the brass buttons, by tapping a page, or by swiping.
- **Read aloud.** The narrator reads each page in turn and flips the pages as it goes. You can choose the voice (British voices are listed first) and the speed, and pause, resume or stop.

**Stack:** Next.js (App Router), Supabase (Auth, Postgres, Storage), pdf.js and the Web Speech API. It deploys to Vercel.

## 1. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste the contents of `supabase/migrations/0001_reading_room.sql`, and run it.
   - This creates a `books` table and a private `books` storage bucket with a 50 MB limit per file.
   - Row-level security means each reader can only see their own books and files.
3. Go to **Authentication → URL Configuration** and set **Site URL** to your Vercel URL. Add `http://localhost:3000` under **Redirect URLs**.
4. Email confirmation is on by default. For a single-user library you can turn it off under **Authentication → Providers → Email**.

## 2. Run it locally

```bash
cp .env.example .env.local   # fill in URL + anon key from Supabase → Project Settings → API
npm install                  # also copies the pdf.js worker into /public
npm run dev
```

Then open http://localhost:3000, register for an account, and add a PDF.

## 3. Deploy to Vercel

1. Push the repo to GitHub and import it in Vercel. Vercel detects Next.js automatically.
2. Under **Settings → Environment Variables**, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. Deploy. Then add the production URL to the Supabase Auth redirect URLs.

## Notes

- **Scanned PDFs:** these are images with no text layer, so the narrator has nothing to read. It says so and stops after three empty pages.
- **Voices:** the available voices depend on your browser and operating system. Chrome and Edge offer the most.
- **Faster reopening:** opened PDFs are cached in the browser's Cache Storage, so the same book doesn't download again each time.

## Layout

```
app/                 routes: / (library), /read/[id] (reader)
components/          Library, BookCard, Reader, SignIn, dialogs
lib/flipbook.ts      PDF rendering + page-turn animation engine
lib/narrator.ts      read-aloud engine (Web Speech API)
lib/books.ts         Supabase data access (books table + storage)
supabase/migrations  database schema & security policies
```
