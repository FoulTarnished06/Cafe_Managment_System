# Dopamine

Dopamine is software that runs a cafe. Each cafe that signs up gets three things:

- **A customer page** at its own address, with the menu, opening hours and table booking. Every table has a printed code: guests scan it, order and pay from their phone (UPI, card or cash), and follow their order from the kitchen to the table. Dishes carry Indian veg, egg and non-veg marks and their allergens.
- **A staff portal**: a live kitchen queue with a new-order sound, tables and open bills (split, discount, move, void), pickup orders, bookings and the waitlist, waste logging and stock counts, closing the day, and each person's own shifts, clocked hours, pay, time off, shift swaps and account.
- **An admin portal**: the day's sales, a sales report and profit and loss, a forecast of the coming week, waste warnings and reorders, purchase orders to suppliers, payroll and approvals, expenses, guest feedback and the loyalty card, a profit what-if tool, and editors for the menu, recipes, stock, tables, staff, shifts and the cafe's page.

This is version 2. See [CHANGELOG.md](CHANGELOG.md) for what each version added, and [CHECKLIST.md](CHECKLIST.md) for every function and how it is checked.

### The customer page

- **Sixteen styles and nine layouts.** The style sets colour, type and photo frames; the layout sets the page's shape: photo first, menu first, magazine, split, one screen, gallery wall, booking first, story first, or broadsheet. Any style works with any layout. The chosen style also dresses the staff and admin portals, in a calmer version. The styles: Editorial in motion, Editorial black, Editorial green, Green coffee house, Warm and homely, Irani cafe, Amber terminal, Minimalism, Brutalism & Neobrutalism, Constructivism, Swiss Style, Editorial Style, Hand-Drawn Style, Retro, Flat and Bento Style.
- **Sections.** The admin picks which sections show (ordering, menu, story, visit and booking) and in what order.
- **A photo library** of 85 freely licensed photographs (coffee, tea and chai, bakes, plates, rooms, outside, the counter, roasting and baking). Admins pick from it or upload their own. The page credits the photographers of the library photos it shows.
- **Draft and publish.** Changes to the page wait as a draft, with a live preview at computer and phone sizes, until the admin publishes them.

### Ordering and paying

- **Options on dishes**, such as size, milk or sugar, each with its own extra price.
- **Pickup orders** from the cafe's page, with a tracking page for the guest.
- **GST** at the cafe's rate, included in prices or added on top, shown as CGST and SGST on every receipt. Receipts print or save as a PDF.
- **Split bills**, so each person pays their own share by any method, plus discounts, voids before paying, refunds after, and moving or merging tables.
- **Indian menu marks**: veg, egg and non-veg, with allergens. Dishes show as sold out when an ingredient runs short.

### For the team

Staff log in with an invite link the admin shares, then clock in and out, see their hours and pay for the week or month, ask for time off, offer shifts to colleagues, and say when they can work. The admin approves timesheets, leave and swaps in one place, and downloads payroll as a CSV. Pay is clocked hours times each person's hourly rate, before deductions.

### For guests

Each booking has its own link to confirm or cancel. When a time is full, guests can join a waitlist, and a cancellation books the first one who fits automatically. After paying, guests can collect a loyalty stamp by phone number and leave a rating and note, which only the admin sees.

### Getting started

A new cafe signs up and goes through six steps: opening hours, style and layout, words and photos, a starter menu (coffee bar, chai and snacks, bakery, or all-day kitchen, each with photos, diet marks and allergens), tables, and publish. Its page starts with library photos, so it is never empty. Table cards with each table's code print four to an A4 page, in the cafe's style, or save as a PDF.

## What the models do

All four are trained on each cafe's own sales; nothing is hard-coded.

| Feature | How it works |
|---|---|
| Add-on suggestions | Market-basket analysis of the last 90 days: for the items in a guest's order, it suggests the item most often added (by confidence × lift) and says what share of customers add it. |
| Demand forecast | A gradient-boosted model (scikit-learn, Poisson loss) per cafe, predicting each item for every open hour of the next seven days from weekday, hour, item, trend and price. The last 14 days are held back to measure its error against the rule "same as that weekday last week", and both numbers are shown. |
| Waste and reorders | Compares stock, use-by dates and recipes with the forecast: what will spoil before it's used, what won't last three days, and how many of each baked item to make in the morning and afternoon batches. |
| Profit what-if | Next week's profit if prices, staff per shift or the stock order change. Price sensitivity is estimated from the cafe's own past price changes by regression, with unchanged items as a comparison group. |

When a bill is paid, each dish's recipe is taken out of stock, so the stock list stays current. Staff log what's thrown away and count the shelves, and the admin turns reorder suggestions into purchase orders. Receiving an order puts it back in stock.

## Run it

You need **Python 3.11+** and **Node.js 20+**.

### Upgrading from v1

Just start Dopamine as usual. On start it adds the new tables and columns to your existing database and keeps all its data. To get the v2 demo data (dish options, suppliers, clocked hours and payments), rebuild it: `backend/.venv/Scripts/python -m app.seed --reset`, run from the `backend` folder.

### Windows

Double-click **`start.bat`**. The first time, it installs everything Dopamine needs, which takes a few minutes; after that it starts straight away. It opens http://localhost:8000 in your browser. Keep its window open while you use Dopamine, and press Ctrl+C in it to stop.

To install again from scratch, double-click **`setup.bat`**.

What they run, if you prefer a terminal:

```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1
powershell -ExecutionPolicy Bypass -File start.ps1
```

`setup.ps1` installs everything once: the Python packages, a portable PostgreSQL inside the project folder (no admin rights needed), the demo data and the built frontend. Add `-SQLite` to skip PostgreSQL. `start.ps1` starts the database and the app; add `-Port 8080` to use another port or `-NoBrowser` to not open the browser. The .bat files accept the same options.

### macOS and Linux

```bash
./setup.sh
./start.sh
```

This uses PostgreSQL if `initdb` and `pg_ctl` are installed (`brew install postgresql@16` or `apt install postgresql`), and SQLite otherwise.

## Demo cafes

Setup adds four cafes, each with four months of generated sales so the forecasts have something to learn from.

| Cafe | Style | Layout | Customer page | Owner login |
|---|---|---|---|---|
| Kettle Theory | Editorial in motion | Photo first | `/c/kettle-theory` | owner@kettletheory.example |
| The Marble Table | Irani cafe | Menu first | `/c/marble-table` | owner@marbletable.example |
| Night Shift Coffee | Amber terminal | Magazine | `/c/night-shift` | owner@nightshift.example |
| Mayuri | Retro | Gallery wall | `/c/mayuri` | owner@mayuri.example |

The password for every demo account is `dopamine123`. Each cafe also has kitchen and floor staff, such as `arjun@kettletheory.example` (kitchen) and `priya@kettletheory.example` (floor). Mayuri, a South Indian tiffin and Bombay snacks cafe, has its own menu of 14 dishes and its own team: `ravi@mayuri.example` and `meena@mayuri.example` in the kitchen, and `lakshmi@`, `divya@`, `suresh@` and `kiran@mayuri.example` on the floor. To try ordering from a table, open **Tables and codes** in the admin portal and follow a table's link.

Every demo cafe also has a guest account, `rhea@guest.example`, with a booking for tomorrow evening. Guests log in from **Log in** at the top of a cafe's page, at `/c/<cafe>/login`.

### Guest accounts and paying ahead

Guests book a table (dine in) or order for pickup from the cafe's page, with or without an account.

- **With an account**, they book and order without paying ahead, pay at the cafe, and see their bookings and pickup orders on their account page.
- **Without an account** (a quick booking), they pay ahead: a deposit a head for a table, 100 by default, which comes off their bill once they're seated, or the whole order for pickup. The page tells them this is to reduce fake orders and food wastage. A booking cancelled at least 2 hours ahead gets its deposit back; a later cancellation or a no-show keeps it.

The admin sets the deposit, or turns it off with 0, under **Your cafe page**. Staff see what each booking paid ahead in **Bookings**.

To build the demo data again from scratch: `backend/.venv/Scripts/python -m app.seed --reset` (on macOS and Linux, `backend/.venv/bin/python`), run from the `backend` folder.

Payments are simulated: paying marks the bill paid and updates stock, and no money moves. The UPI code points at a demo address, so scanning it can't take real money.

## How it's built

| Part | Built with |
|---|---|
| Backend | FastAPI, SQLAlchemy, PostgreSQL (or SQLite), WebSockets for the live kitchen screen |
| Models | scikit-learn and NumPy |
| Frontend | React, TypeScript and Vite; fonts are bundled so it works offline |

```
backend/
  app/
    main.py          app setup; serves the API, uploads and the built frontend
    models.py        database tables
    routers/         auth, public (customers), staff, admin, insights
    ml/              recommend.py, forecast.py, waste.py, simulate.py
    services.py      bookings, orders, payments and stock rules
    seed.py          demo cafes and their sales history
    library.py       the photo library, its credits, and the starter menus
    billing.py       option prices, GST, split payments, discounts, voids, refunds and receipts
    migrate.py       adds new tables and columns to an older database on start
    routers/         also people (pay and time off), kitchen (stock work), guests, reports
  tests/             end-to-end checks of the main flows
frontend/
  public/
    library/         the photo library, its list (library.json) and credits
    product/         screenshots of Dopamine for the landing page
  src/
    pages/           landing, customer, staff and admin pages
    themes/          the seven styles and the five layouts
    motion/          the scroll and 3D scenes
    components/      app frame, charts, photo picker, page preview
```

API documentation is at http://localhost:8000/docs while the app is running.

### Settings

Settings are read from `backend/.env`:

| Name | What it does |
|---|---|
| `DATABASE_URL` | Database connection. Setup writes this for you. |
| `SECRET_KEY` | Signs login tokens. Without it, one is generated in `backend/.secret_key`. |
| `TOKEN_HOURS` | How long a login lasts. The default is 72. |

### Working on it

Run the backend with reload, and the frontend dev server, which forwards `/api` to the backend:

```bash
cd backend && .venv/Scripts/python -m uvicorn app.main:app --reload --port 8000
cd frontend && npm run dev
```

Then open http://localhost:5173.

Run the checks from the `backend` folder:

```bash
.venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m pytest tests
```

## Photo credits

All photographs come from Wikimedia Commons, and each keeps its own licence. The photo library's photographers and licences are listed in [frontend/public/library/CREDITS.md](frontend/public/library/CREDITS.md), and the demo cafes' photos in [frontend/public/demo/CREDITS.md](frontend/public/demo/CREDITS.md). Each cafe page credits the library photos it shows in its footer.
