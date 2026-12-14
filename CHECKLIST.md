# Function checklist

Every function in Dopamine, and how it is checked. Run the checks yourself:

- **Backend tests** (`backend/tests`): `cd backend` then `.venv/Scripts/python -m pytest tests`. They run on a throwaway database. At the end, pytest prints how many of the API's routes the tests reached; it should say all of them.
- **Screen sweep**: every screen is opened in a browser as a guest, a floor staff member and an admin, and every layout is rendered in every style. A screen passes when it loads with no error in the console, no failed request, nothing stuck on "Loading", and nothing wider than the screen.

Last full run: **20 tests passed, 126 of 126 API routes reached; screen sweep: 193 checks (50 screens as guest, floor staff and admin, 144 layout and style combinations, 6 at phone size), no problems.**

## Guests

| Function | Checked by | Result |
|---|---|---|
| Landing page, with the black and green looks | sweep, landing page | Pass |
| Sign up a new cafe, then the six setup steps | test `test_starter_menu_tables_and_diet_marks`, sweep `/admin/setup` | Pass |
| Log in, and staff kept out of admin screens | tests `test_staff_cannot_open_admin`, `test_health_and_me`; sweep | Pass |
| Cafe page in all nine layouts and all sixteen styles | test `test_page_upload_discard_setup_and_every_style_and_layout`; sweep, 144 combinations | Pass |
| Menu with diet marks, allergens and sold-out dishes | tests `test_starter_menu_tables_and_diet_marks`, `test_waste_counts_sold_out_and_purchase_orders` | Pass |
| Book a table; no double booking | test `test_bookings_do_not_double_book` | Pass |
| Booking link: confirm or cancel | test `test_booking_link_waitlist_loyalty_and_feedback`; sweep | Pass |
| Waitlist, booked in automatically on a cancellation | tests `test_booking_link_waitlist_loyalty_and_feedback`, `test_bookings_waitlist_and_staff_tools`; sweep | Pass |
| Order from the table, with options and their prices | test `test_options_gst_discount_split_void_refund_move_and_takeaway`; sweep | Pass |
| Add-on suggestion while ordering | test `test_learned_features_on_real_history` | Pass |
| Follow the order from the kitchen to the table | test `test_table_service_from_the_staff_side`; sweep | Pass |
| Pay at the table: UPI code, card, cash; split between people | test `test_options_gst_discount_split_void_refund_move_and_takeaway` | Pass |
| Receipt with GST, printable | tests above; sweep `/receipt` | Pass |
| Guest account: create, log in, see bookings and pickup orders; a guest login can't open staff pages or another cafe's account | test `test_customer_accounts_and_what_they_can_open` | Pass |
| Book without an account: deposit a head, taken off the bill once seated | test `test_booking_without_an_account_pays_a_deposit_that_comes_off_the_bill` | Pass |
| Deposit refunded when cancelled 2 or more hours ahead, kept when later; deposits can be turned off | test `test_deposit_refunds_and_turning_deposits_off` | Pass |
| Pickup without an account is paid when ordered | test `test_pickup_without_an_account_is_paid_when_ordered` | Pass |
| Order for pickup, track it, pay online or at the counter | tests `test_options_...takeaway`, `test_pickup_paid_at_the_counter`; sweep | Pass |
| Loyalty stamp after paying, reward | test `test_booking_link_waitlist_loyalty_and_feedback` | Pass |
| Feedback after paying, seen only by the admin | test `test_booking_link_waitlist_loyalty_and_feedback` | Pass |

## Staff

| Function | Checked by | Result |
|---|---|---|
| Kitchen queue, live updates, new-order sound, times to ready | tests `test_cafe_setup_order_and_payment`, `test_table_service_from_the_staff_side`; sweep `/staff` | Pass |
| Tables and bills: take payment, split, discount, void, move or merge | tests `test_options_...`, `test_table_service_from_the_staff_side`; sweep | Pass |
| Pickup orders page (admin and staff menus): time, guest, phone, dishes, paid or not; move it along, take payment; a line on Today | test `test_pickup_paid_at_the_counter` | Pass |
| Bookings and the waitlist | test `test_bookings_waitlist_and_staff_tools`; sweep | Pass |
| Loyalty card look-up and giving a reward | tests `test_booking_link_...`, `test_bookings_waitlist_and_staff_tools` | Pass |
| Log waste; count stock | test `test_waste_counts_sold_out_and_purchase_orders`; sweep | Pass |
| Close the day against counted cash | tests `test_close_out_expenses_report_and_csv`, `test_money_lists`; sweep | Pass |
| Clock in and out; my pay for the week or month | test `test_staff_invite_clock_pay_leave_and_swap`; sweep | Pass |
| Time off requests and withdrawing them | tests `test_staff_invite_...`, `test_staff_self_service_and_admin_lists` | Pass |
| Offer, take and withdraw shift swaps | tests `test_staff_invite_...`, `test_staff_self_service_and_admin_lists` | Pass |
| My account: details, password, availability | test `test_staff_self_service_and_admin_lists`; sweep | Pass |
| Join from an invite link | test `test_staff_invite_clock_pay_leave_and_swap`; sweep | Pass |

## Admin

| Function | Checked by | Result |
|---|---|---|
| Today: the day's numbers and charts | test `test_learned_features_on_real_history`; sweep | Pass |
| Approvals: timesheets, leave, swaps | test `test_staff_invite_clock_pay_leave_and_swap`; sweep | Pass |
| Reports: sales, best sellers, busiest hours, profit and loss, CSV | test `test_close_out_expenses_report_and_csv`; sweep | Pass |
| Payments list and refunds | tests `test_close_out_...`, `test_options_...` | Pass |
| Forecast, with its accuracy check, and retraining | test `test_learned_features_on_real_history`; sweep | Pass |
| Waste and reorders | test `test_learned_features_on_real_history`; sweep | Pass |
| Profit what-if | test `test_learned_features_on_real_history`; sweep | Pass |
| Payroll and its CSV | tests `test_staff_invite_...`, `test_staff_self_service_and_admin_lists` | Pass |
| Expenses and the days closed | tests `test_close_out_...`, `test_money_lists`; sweep | Pass |
| Menu editor: options, diet, allergens, recipes, starter menus | tests `test_options_...`, `test_editors_menu_stock_tables_staff_shifts` | Pass |
| Stock: add, edit, restock, remove, supplier | test `test_editors_menu_stock_tables_staff_shifts`; sweep | Pass |
| Suppliers and purchase orders, from the reorder list, received into stock | tests `test_waste_counts_...`, `test_learned_features_on_real_history` | Pass |
| Staff and shifts; invite links | test `test_editors_menu_stock_tables_staff_shifts`; sweep | Pass |
| Guests and feedback; loyalty numbers | tests `test_booking_link_...`, `test_bookings_waitlist_...`; sweep | Pass |
| Tables, codes and printable table cards | test `test_editors_menu_stock_tables_staff_shifts`; sweep `/admin/tables/print` | Pass |
| Cafe page: words, photos (upload or library), GST, pickup, loyalty | tests `test_page_upload_...`, `test_close_out_...` | Pass |
| Style and layout with live preview; draft, publish and discard | tests `test_cafe_setup_order_and_payment`, `test_page_upload_...`; sweep | Pass |
| Cafes can't see each other's data | test `test_cafes_cannot_see_each_other` | Pass |

## Running it

| Function | Checked by | Result |
|---|---|---|
| `setup.bat` / `setup.ps1` installs everything, with PostgreSQL | run on Windows during v1 and v2 | Pass |
| `start.bat` / `start.ps1` starts PostgreSQL and the app; warns if it's already running | run on Windows | Pass |
| A v1 database upgrades to v2 on start, keeping its data | run against the PostgreSQL database from v1 | Pass |
