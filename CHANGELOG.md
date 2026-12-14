# Changelog

## v2.4

- A Pickup orders page in the admin and staff menus. It lists every pickup waiting, soonest first, with the guest's phone, the dishes, the total and whether it's paid, and lets staff move each order along and take payment at the counter.
- The admin's Today page says how many pickup orders are waiting and when the next is due. The Tables screen points to the new page.

## v2.3

- Guest accounts at each cafe: guests log in or create an account from the cafe's page, and see their bookings and pickup orders.
- The booking form offers Dine in or Pickup. With an account, guests pay at the cafe. Without one (a quick booking), they pay ahead: a deposit a head for a table, which comes off the bill once seated, or the whole order for pickup. The page says this is to reduce fake orders and food wastage.
- Deposits come back when a booking is cancelled at least 2 hours ahead. The admin sets the deposit, or turns it off, and staff see what each booking paid ahead.
- Fixed "Cannot read properties of null (reading 'reset')" after booking a table. The booking went through but the form showed an error. The same fault in five admin and staff forms is fixed too.
- Each demo cafe has a guest account, `rhea@guest.example`.

## v2.2

- A fourth demo cafe, Mayuri: South Indian tiffin, filter coffee and Bombay snacks in Jayanagar, Bengaluru, with its own menu of 14 dishes and photos, its own staff and suppliers, a breakfast-heavy day, and four months of sales.
- Demo cafes can each have their own menu, ingredients, staff, suppliers and opening time.
- Three photos added to the library: idli with sambar, medu vada, and filter coffee in steel tumblers.
- The gallery wall layout shows five photos, one large and four small, so the block is a full rectangle.

## v2.1

- Four more page layouts: Gallery wall, Booking first, Story first and Broadsheet, for nine in all.
- Choosing one of the new styles failed on a server still running v1. The style screen now shows such errors at the top, and `start.bat` says clearly when Dopamine is already running.
- The landing page photos are large again and sit beside the title, and the black or green switch is a small two-option toggle that lines up with the menu.
- A checklist of every function (CHECKLIST.md), backed by tests that reach every API route and a sweep that opens every screen and every layout in every style.

## v2.0

**Look**
- Nine new styles: Minimalism, Brutalism & Neobrutalism, Constructivism, Swiss Style, Editorial Style, Hand-Drawn Style, Retro, Flat and Bento Style, for sixteen in all. Each comes with a quiet version for the staff and admin screens and its own table cards.
- The landing page has a second look, Green coffee house, with a switch in the header. Its screenshots are bigger, its spacing tighter, and the photo stack stays clear of the title.

**Staff and pay**
- Clock in and out, with hours and pay for the week or month on each person's own screen.
- Time off requests, shift swaps between colleagues, and availability.
- Invite links, so new staff set their own password.
- Approvals for timesheets, leave and swaps, and payroll for any period with a CSV download.

**Ordering and bills**
- Options on dishes with extra prices.
- Pickup orders from the cafe's page, with a tracking page.
- GST on every bill, and receipts that print or save as a PDF.
- Split bills, discounts, voids, refunds, and moving or merging tables.

**Kitchen and stock**
- A sound for new orders, and how long orders take to be ready.
- Dishes show as sold out when an ingredient runs short.
- Waste logging and stock counts from the staff screens.
- Suppliers, and purchase orders drafted from the reorder suggestions.

**Guests**
- A link for each booking to confirm or cancel it.
- A waitlist that books guests in when a table frees up.
- A loyalty stamp card, and private feedback after paying.

**Reports**
- Closing the day: takings by cash, UPI and card, against the cash counted.
- Expenses, and profit and loss.
- A sales report with best sellers, busiest hours and sales per staff hour, with CSV downloads.
- A payments list where paid items can be refunded.

**Under the hood**
- The admin menu is grouped under headings.
- An existing v1 database is upgraded automatically on start, keeping its data.

## v1.0

- Three portals: the customer page with table ordering and booking, the staff portal and the admin portal.
- Seven styles and five page layouts, a photo library of 85 photographs, draft and publish, and setup steps after sign-up.
- Add-on suggestions, an hourly demand forecast, waste warnings and reorders, and a profit what-if, all learned from each cafe's own sales.
- Demo cafes with four months of generated sales, one-command install and start, and `start.bat`.
