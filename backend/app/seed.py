"""Demo cafes with made-up sales history, so forecasts and recommendations have something to learn from.

Run with:  python -m app.seed          (adds the demo cafes if they aren't there yet)
           python -m app.seed --reset  (deletes them and builds them again)

The history follows simple, realistic patterns: busy mornings and evenings, busier weekends, a slow
upward trend, items that are often ordered together, a price rise two months ago that lowered demand
for those items a little, and some waste every day.
"""
import math
import random
import secrets
import sys
from datetime import date, datetime, time, timedelta

from sqlalchemy import delete, insert, select, text

from .db import Base, SessionLocal, engine
from .library import photo as library_photo
from .migrate import upgrade
from .models import (DEFAULT_SECTIONS, Cafe, CafeTable, Customer, Ingredient, LeaveRequest, MenuItem, Order, OrderLine, PurchaseOrder,
                     Payment, RecipeLine, Reservation, Shift, StockCount, Supplier, SwapRequest, TimeEntry, User, WasteLog, Expense, CloseOut)
from .security import hash_password

HISTORY_DAYS = 120
DEMO_PASSWORD = "dopamine123"

# name: (unit, cost per unit, shelf life in days)
INGREDIENTS = {
    "Coffee beans": ("g", 1.6, 60), "Milk": ("ml", 0.06, 5), "Tea leaves": ("g", 0.8, 180),
    "Sugar": ("g", 0.05, 365), "Chai spices": ("g", 2.0, 120), "Buns": ("pcs", 12, 3), "Butter": ("g", 0.55, 30),
    "Sourdough": ("pcs", 11, 4), "Paneer": ("g", 0.42, 4), "Eggs": ("pcs", 7, 14), "Flour": ("g", 0.05, 180),
    "Dark chocolate": ("g", 1.2, 180), "Walnuts": ("g", 1.4, 90), "Cinnamon": ("g", 2.2, 365), "Lemons": ("pcs", 5, 10),
    "Green chutney": ("g", 0.3, 3),
}

# name, category, price, description, recipe, photo, batch baked
MENU = [
    ("Masala chai", "Tea", 90, "Ginger and cardamom, brewed in the pot",
     {"Tea leaves": 6, "Milk": 120, "Sugar": 10, "Chai spices": 2}, "/demo/chai-cup.jpg", False),
    ("Irani chai", "Tea", 70, "Slow-brewed with condensed milk", {"Tea leaves": 7, "Milk": 140, "Sugar": 14}, "", False),
    ("Lemon tea", "Tea", 80, "Black tea, fresh lemon, honey", {"Tea leaves": 5, "Lemons": 0.5, "Sugar": 8}, "", False),
    ("Espresso", "Coffee", 140, "Double shot", {"Coffee beans": 18}, "/demo/espresso-pour.jpg", False),
    ("Cappuccino", "Coffee", 180, "Double shot, steamed milk", {"Coffee beans": 18, "Milk": 150}, "/demo/latte-pour.jpg", False),
    ("Cold brew", "Coffee", 210, "Steeped for 16 hours", {"Coffee beans": 24, "Milk": 40}, "/demo/espresso-portafilter.webp", False),
    ("Pour-over", "Coffee", 240, "Single estate, made by hand", {"Coffee beans": 20}, "/demo/pour-over.jpg", False),
    ("Bun maska", "Food", 80, "Soft bun, salted butter", {"Buns": 1, "Butter": 20}, "/demo/bun-maska.jpg", False),
    ("Paneer toastie", "Food", 220, "Green chutney, sourdough", {"Sourdough": 2, "Paneer": 80, "Butter": 10, "Green chutney": 20}, "", False),
    ("Egg bhurji pav", "Food", 160, "Spiced scrambled eggs, two buns", {"Eggs": 2, "Buns": 2, "Butter": 15}, "", False),
    ("Cinnamon bun", "Bakes", 160, "Baked twice a day", {"Flour": 80, "Butter": 25, "Sugar": 20, "Cinnamon": 2}, "/demo/glazed-bun.jpg", True),
    ("Walnut brownie", "Bakes", 150, "Served warm", {"Flour": 40, "Dark chocolate": 45, "Butter": 30, "Walnuts": 15, "Sugar": 25, "Eggs": 0.5}, "", True),
    ("Butter croissant", "Bakes", 170, "Baked every morning", {"Flour": 70, "Butter": 40}, "", True),
]

# Diet mark and allergens for each item, and library photos for items that have none of their own.
DIET = {
    "Masala chai": ("veg", ["milk"]), "Irani chai": ("veg", ["milk"]), "Lemon tea": ("veg", []),
    "Espresso": ("veg", []), "Cappuccino": ("veg", ["milk"]), "Cold brew": ("veg", ["milk"]), "Pour-over": ("veg", []),
    "Bun maska": ("veg", ["gluten", "milk"]), "Paneer toastie": ("veg", ["gluten", "milk"]),
    "Egg bhurji pav": ("egg", ["egg", "gluten", "milk"]), "Cinnamon bun": ("veg", ["gluten", "milk"]),
    "Walnut brownie": ("egg", ["gluten", "milk", "egg", "nuts"]), "Butter croissant": ("veg", ["gluten", "milk"]),
}
SUPPLIERS = [("Hill Estate Coffee", "080 4000 1100", ["Coffee beans"]),
             ("Morning Dairy", "020 4000 2200", ["Milk", "Butter", "Paneer", "Eggs"]),
             ("Corner Bakery Supplies", "022 4000 3300", ["Buns", "Sourdough", "Flour", "Dark chocolate", "Walnuts", "Sugar", "Cinnamon"]),
             ("Fresh Greens Market", "020 4000 4400", ["Lemons", "Green chutney", "Tea leaves", "Chai spices"])]

# Choices guests make, with extra prices. Historical orders are at the base price.
SIZE = {"name": "Size", "required": True, "choices": [{"name": "Regular", "price": 0}, {"name": "Large", "price": 40}]}
MILK = {"name": "Milk", "choices": [{"name": "Oat milk", "price": 40}, {"name": "Almond milk", "price": 50}]}
SUGAR = {"name": "Sugar", "choices": [{"name": "No sugar", "price": 0}, {"name": "Less sugar", "price": 0}, {"name": "Extra sugar", "price": 0}]}
ITEM_OPTIONS = {"Cappuccino": [SIZE, MILK], "Cold brew": [SIZE, MILK], "Masala chai": [SUGAR], "Irani chai": [SUGAR],
                "Espresso": [{"name": "Shots", "choices": [{"name": "Extra shot", "price": 60}]}]}
ITEM_PHOTOS = {"Irani chai": "tea-01", "Lemon tea": "tea-06", "Paneer toastie": "plates-16",
               "Egg bhurji pav": "plates-12", "Walnut brownie": "bakes-04", "Butter croissant": "bakes-01"}

# What people tend to order together, and how likely the second item is.
PAIRS = {
    "Masala chai": [("Bun maska", .55), ("Egg bhurji pav", .15)], "Irani chai": [("Bun maska", .6)],
    "Cappuccino": [("Cinnamon bun", .35), ("Butter croissant", .3)], "Espresso": [("Walnut brownie", .2)],
    "Cold brew": [("Walnut brownie", .4)], "Pour-over": [("Butter croissant", .3)],
    "Paneer toastie": [("Cold brew", .3), ("Lemon tea", .25)], "Egg bhurji pav": [("Masala chai", .5)],
}

# Share of first picks by time of day.
DAYPART = {
    "morning": {"Cappuccino": 5, "Espresso": 2, "Masala chai": 4, "Irani chai": 2, "Butter croissant": 2, "Egg bhurji pav": 2, "Pour-over": 1.5},
    "midday": {"Paneer toastie": 4, "Cold brew": 3, "Cappuccino": 3, "Lemon tea": 2, "Masala chai": 2, "Egg bhurji pav": 1.5},
    "evening": {"Masala chai": 5, "Irani chai": 3, "Cold brew": 2.5, "Cappuccino": 2.5, "Walnut brownie": 2, "Cinnamon bun": 2, "Pour-over": 1},
}
HOURLY = {8: .45, 9: .85, 10: .8, 11: .6, 12: .7, 13: .85, 14: .6, 15: .5, 16: .7, 17: .85, 18: 1.0, 19: .95, 20: .75, 21: .55, 22: .35}
WEEKDAY = [.82, .8, .86, .9, 1.05, 1.32, 1.22]
RAISED = {"Cappuccino", "Cold brew", "Walnut brownie"}  # 10% dearer from 60 days ago
ELASTICITY = -1.2

STAFF = [("Priya", "floor", "Barista", 140), ("Arjun", "kitchen", "Cook", 150), ("Sana", "kitchen", "Baker", 145),
         ("Rohan", "floor", "Server", 120), ("Nisha", "floor", "Server", 120)]

# Everything about a cafe's menu and team that the generator needs. Each demo cafe uses a kit.
COFFEE_BAR = {
    "ingredients": INGREDIENTS, "menu": MENU, "diet": DIET, "suppliers": SUPPLIERS, "options": ITEM_OPTIONS,
    "photos": ITEM_PHOTOS, "pairs": PAIRS, "daypart": DAYPART, "raised": RAISED, "staff": STAFF, "hourly": HOURLY,
    # (ingredient, typical daily amount, reason) thrown away each day
    "waste": [("Milk", 600, "expired"), ("Buns", 3, "expired"), ("Paneer", 120, "expired"), ("Flour", 160, "unsold bake")],
    # ingredient: (days until its batch expires or None, days of stock on hand) to make the waste page interesting
    "tight": {"Milk": (None, 1.4), "Paneer": (1, 1.9), "Buns": (2, 2.6)},
    "reward": "A free masala chai",
}

# ---------- Mayuri: a South Indian tiffin and Bombay snacks cafe ----------

MAYURI_INGREDIENTS = {
    "Filter coffee powder": ("g", 0.9, 90), "Milk": ("ml", 0.06, 5), "Sugar": ("g", 0.05, 365), "Tea leaves": ("g", 0.8, 180),
    "Chai spices": ("g", 2.0, 120), "Dosa batter": ("g", 0.08, 2), "Idli batter": ("g", 0.07, 2), "Urad dal batter": ("g", 0.1, 2),
    "Potato masala": ("g", 0.12, 1), "Sambar": ("ml", 0.05, 1), "Coconut chutney": ("g", 0.15, 1), "Poha flakes": ("g", 0.07, 120),
    "Peanuts": ("g", 0.16, 120), "Pav buns": ("pcs", 5, 3), "Butter": ("g", 0.55, 30), "Ghee": ("g", 0.7, 120),
    "Besan": ("g", 0.09, 180), "Cooking oil": ("ml", 0.15, 180), "Ice cream": ("g", 0.3, 60), "Flour": ("g", 0.05, 180),
    "Cocoa": ("g", 1.0, 365), "Bananas": ("pcs", 6, 5), "Walnuts": ("g", 1.4, 90), "Eggs": ("pcs", 7, 14),
}
# name, category, price, description, recipe, photo (a library photo id, or none), batch made
MAYURI_MENU = [
    ("Filter coffee", "Coffee and chai", 60, "Strong decoction and frothed milk, served in a steel tumbler",
     {"Filter coffee powder": 12, "Milk": 110, "Sugar": 10}, "coffee-18", False),
    ("Masala chai", "Coffee and chai", 50, "Ginger, cardamom and a little pepper", {"Tea leaves": 5, "Milk": 110, "Sugar": 10, "Chai spices": 2}, "tea-09", False),
    ("Kulhad chai", "Coffee and chai", 70, "Slow-boiled chai in a clay cup", {"Tea leaves": 6, "Milk": 130, "Sugar": 12, "Chai spices": 2}, "tea-03", False),
    ("Cold coffee", "Coffee and chai", 140, "Filter coffee shaken with milk, a scoop of ice cream on top",
     {"Filter coffee powder": 14, "Milk": 200, "Sugar": 15, "Ice cream": 40}, "coffee-08", False),
    ("Idli sambar", "Tiffin", 80, "Three soft idlis, sambar and coconut chutney", {"Idli batter": 180, "Sambar": 150, "Coconut chutney": 40}, "plates-18", False),
    ("Medu vada", "Tiffin", 70, "Two crisp lentil vadas, sambar and chutney",
     {"Urad dal batter": 120, "Cooking oil": 25, "Sambar": 120, "Coconut chutney": 30}, "plates-19", False),
    ("Plain dosa", "Tiffin", 100, "Thin and crisp, with sambar and chutney",
     {"Dosa batter": 160, "Ghee": 8, "Sambar": 150, "Coconut chutney": 40}, "plates-05", False),
    ("Masala dosa", "Tiffin", 130, "Potato masala inside, sambar and chutney on the side",
     {"Dosa batter": 170, "Potato masala": 120, "Ghee": 10, "Sambar": 150, "Coconut chutney": 40}, "plates-06", False),
    ("Ghee roast dosa", "Tiffin", 160, "Roasted in ghee until golden, rolled long",
     {"Dosa batter": 180, "Ghee": 25, "Sambar": 150, "Coconut chutney": 40}, "plates-07", False),
    ("Poha", "Bombay snacks", 70, "Flattened rice, peanuts, curry leaves and lemon",
     {"Poha flakes": 90, "Peanuts": 15, "Cooking oil": 10}, "plates-04", False),
    ("Vada pav", "Bombay snacks", 40, "Potato vada in a soft pav, garlic and green chutney",
     {"Pav buns": 1, "Potato masala": 90, "Besan": 30, "Cooking oil": 20}, "plates-02", False),
    ("Bun maska", "Bombay snacks", 50, "Soft bun, salted butter", {"Pav buns": 1, "Butter": 20}, "bakes-15", False),
    ("Banana walnut cake", "Bakes", 90, "Baked every morning",
     {"Flour": 50, "Bananas": 0.5, "Walnuts": 12, "Sugar": 20, "Butter": 20, "Eggs": 0.5}, "bakes-06", True),
    ("Chocolate cake", "Bakes", 120, "Dark and moist, baked twice a day",
     {"Flour": 50, "Cocoa": 15, "Sugar": 30, "Butter": 30, "Eggs": 0.5, "Milk": 40}, "bakes-04", True),
]
MAYURI_DIET = {
    "Filter coffee": ("veg", ["milk"]), "Masala chai": ("veg", ["milk"]), "Kulhad chai": ("veg", ["milk"]),
    "Cold coffee": ("veg", ["milk"]), "Idli sambar": ("veg", []), "Medu vada": ("veg", []), "Plain dosa": ("veg", ["milk"]),
    "Masala dosa": ("veg", ["milk", "mustard"]), "Ghee roast dosa": ("veg", ["milk"]), "Poha": ("veg", ["peanuts"]),
    "Vada pav": ("veg", ["gluten"]), "Bun maska": ("veg", ["gluten", "milk"]),
    "Banana walnut cake": ("egg", ["gluten", "milk", "egg", "nuts"]), "Chocolate cake": ("egg", ["gluten", "milk", "egg"]),
}
MAYURI = {
    "ingredients": MAYURI_INGREDIENTS, "menu": MAYURI_MENU, "diet": MAYURI_DIET, "photos": {},
    "suppliers": [("Hillside Coffee Curers", "080 4100 1100", ["Filter coffee powder", "Tea leaves", "Chai spices"]),
                  ("Basavanagudi Dairy", "080 4100 2200", ["Milk", "Butter", "Ghee", "Ice cream", "Eggs"]),
                  ("Sri Lakshmi Provisions", "080 4100 3300", ["Poha flakes", "Peanuts", "Besan", "Cooking oil", "Flour", "Cocoa", "Sugar", "Walnuts"]),
                  ("Gandhi Bazaar Greens", "080 4100 4400", ["Bananas"]),
                  ("Fourth Block Bakehouse", "080 4100 5500", ["Pav buns"])],
    "options": {"Filter coffee": [SUGAR], "Masala chai": [SUGAR], "Kulhad chai": [SUGAR],
                "Cold coffee": [{"name": "Topping", "choices": [{"name": "Extra ice cream", "price": 30}]}],
                "Masala dosa": [{"name": "Extra", "choices": [{"name": "Butter", "price": 20}, {"name": "Cheese", "price": 40}]}],
                "Vada pav": [{"name": "Spice", "required": True, "choices": [{"name": "Mild", "price": 0}, {"name": "Spicy", "price": 0}]}]},
    "pairs": {"Masala dosa": [("Filter coffee", .55)], "Plain dosa": [("Filter coffee", .45)], "Ghee roast dosa": [("Filter coffee", .4)],
              "Idli sambar": [("Medu vada", .45), ("Filter coffee", .4)], "Medu vada": [("Filter coffee", .35)],
              "Vada pav": [("Masala chai", .5)], "Poha": [("Masala chai", .45)], "Bun maska": [("Kulhad chai", .5)],
              "Chocolate cake": [("Cold coffee", .35)]},
    "daypart": {
        "morning": {"Idli sambar": 5, "Filter coffee": 5, "Masala dosa": 4, "Poha": 3, "Medu vada": 2, "Plain dosa": 2, "Masala chai": 2},
        "midday": {"Masala dosa": 4, "Ghee roast dosa": 3, "Cold coffee": 3, "Vada pav": 3, "Filter coffee": 2, "Plain dosa": 2},
        "evening": {"Vada pav": 4, "Masala chai": 4, "Kulhad chai": 3, "Bun maska": 3, "Filter coffee": 3, "Chocolate cake": 2,
                    "Banana walnut cake": 1.5, "Cold coffee": 1.5},
    },
    "raised": {"Masala dosa", "Cold coffee", "Chocolate cake"},
    "staff": [("Lakshmi", "floor", "Floor manager", 170), ("Ravi", "kitchen", "Dosa master", 165), ("Meena", "kitchen", "Cook", 150),
              ("Suresh", "floor", "Server", 120), ("Divya", "floor", "Coffee and chai", 130), ("Kiran", "floor", "Server", 120)],
    # a tiffin place: busiest at breakfast, again in the evening
    "hourly": {7: .75, 8: 1.0, 9: 1.0, 10: .8, 11: .5, 12: .65, 13: .8, 14: .5, 15: .4, 16: .6, 17: .85, 18: .95, 19: .8, 20: .6, 21: .4, 22: .2},
    "waste": [("Milk", 500, "expired"), ("Dosa batter", 700, "expired"), ("Idli batter", 450, "expired"), ("Pav buns", 4, "expired"),
              ("Sambar", 900, "expired")],
    "tight": {"Milk": (None, 1.4), "Dosa batter": (1, 1.6), "Pav buns": (2, 2.4)},
    "reward": "A free filter coffee",
}

DEMO_CAFES = [
    {"slug": "kettle-theory", "name": "Kettle Theory", "theme": "editorial-motion", "base": 150, "seed": 11,
     "tagline": "A late-night coffee and chai bar. Order from your phone at the table.",
     "address": "Lane 5, Koregaon Park, Pune", "close": "23:00",
     "story_title": "Baked to last week's sales", "layout": "photo-first",
     "story_text": "We bake as much as sold on the same day last week, twice a day. Fresh at night, and very little left at closing.",
     "hero": ["/demo/espresso-shots.jpg", "/demo/bun-maska.jpg", "/demo/pour-over.jpg"],
     "story": ["/demo/beans-sorting.jpg", "/demo/roaster-trier.webp", "/demo/beans-cooling.jpg", "/demo/glazed-bun.jpg",
               "/demo/tamping.webp", "/demo/tray.jpg"],
     "owner": ("Meera Iyer", "owner@kettletheory.example")},
    {"slug": "marble-table", "name": "The Marble Table", "theme": "irani", "base": 120, "seed": 23,
     "tagline": "Chai, bun maska and coffee at marble tables, from seven in the morning.",
     "address": "Colaba Causeway, Mumbai", "close": "22:30",
     "story_title": "Buns from our own oven", "layout": "menu-first",
     "story_text": "Buns come out at 8 am and 4 pm, as many as sold on the same day last week.",
     "hero": ["/demo/bun-maska.jpg", "tea-03", "outside-01"],
     "story": ["/demo/buns-chai.jpg", "rooms-05", "/demo/glazed-bun.jpg", "tea-05", "/demo/chai-biscuits.jpg"],
     "owner": ("Farhad Irani", "owner@marbletable.example")},
    {"slug": "night-shift", "name": "Night Shift Coffee", "theme": "terminal", "base": 95, "seed": 37,
     "tagline": "Coffee and small plates until 1 am, for people who work late.",
     "address": "Indiranagar, Bengaluru", "close": "01:00",
     "story_title": "Roasted in small batches", "layout": "magazine",
     "story_text": ("We roast twice a week, to what sold the week before. Nothing sits on the shelf for a month.\n\n"
                    "The espresso is a blend of two Karnataka estates, pulled a little short so it holds up to milk.\n\n"
                    "After ten the kitchen keeps three plates going: a toastie, bhurji pav and the brownie, warm."),
     "hero": ["/demo/espresso-shots.jpg", "counter-03", "coffee-11"],
     "story": ["/demo/beans-cooling.jpg", "/demo/espresso-portafilter.webp", "counter-04", "/demo/roaster-trier.webp"],
     "owner": ("Kabir Rao", "owner@nightshift.example")},
    {"slug": "mayuri", "name": "Mayuri", "theme": "retro", "base": 170, "seed": 53, "kit": MAYURI,
     "tagline": "South Indian tiffin, filter coffee and Bombay snacks, from seven in the morning.",
     "address": "4th Block, Jayanagar, Bengaluru", "open": "07:00", "close": "22:30",
     "story_title": "Batter ground every morning", "layout": "gallery",
     "story_text": ("The dosa and idli batter is ground at five every morning and left to rise until seven. "
                    "Whatever isn't used by closing goes, so the next day starts fresh.\n\n"
                    "The coffee is a chicory blend from the hills near Chikmagalur, brewed in brass filters and "
                    "poured high so it froths.\n\n"
                    "In the evening the counter turns to Bombay snacks: vada pav, poha and bun maska with kulhad chai."),
     "hero": ["plates-06", "tea-03", "plates-18"],
     "story": ["plates-04", "coffee-18", "plates-07", "plates-19", "bakes-15", "rooms-03"],
     "owner": ("Mayuri Kulkarni", "owner@mayuri.example")},
]



def _hours(close: str, opens: str | None = None) -> list[dict]:
    return [{"open": opens or ("08:00" if d < 5 else "09:00"), "close": close, "closed": False} for d in range(7)]


def _daypart(hour: int) -> str:
    return "morning" if hour < 12 else ("midday" if hour < 16 else "evening")


def _pick(rng: random.Random, weights: dict[str, float]) -> str:
    names = list(weights)
    return rng.choices(names, [weights[n] for n in names])[0]


def build_cafe(db, spec: dict) -> None:
    rng = random.Random(spec["seed"])
    today = date.today()
    kit = spec.get("kit", COFFEE_BAR)
    INGREDIENTS, MENU, DIET, SUPPLIERS = kit["ingredients"], kit["menu"], kit["diet"], kit["suppliers"]
    ITEM_OPTIONS, ITEM_PHOTOS, PAIRS, DAYPART, RAISED = kit["options"], kit["photos"], kit["pairs"], kit["daypart"], kit["raised"]
    STAFF, HOURLY = kit["staff"], kit["hourly"]
    resolve = lambda refs: [r if r.startswith("/") else library_photo(r) for r in refs]  # noqa: E731
    cafe = Cafe(slug=spec["slug"], name=spec["name"], theme=spec["theme"], tagline=spec["tagline"],
                address=spec["address"], email=f"hello@{spec['slug'].replace('-', '')}.example",
                hours=_hours(spec["close"], spec.get("open")), story_title=spec["story_title"], story_text=spec["story_text"],
                hero_photos=resolve(spec["hero"]), story_photos=resolve(spec["story"]), layout=spec["layout"],
                sections=list(DEFAULT_SECTIONS), setup_done=True, loyalty_stamps=6, loyalty_reward=kit["reward"],
                about="Every table has a code. Scan it, order from your phone, and the kitchen sees it straight away.")
    db.add(cafe)
    db.flush()

    owner = User(cafe_id=cafe.id, name=spec["owner"][0], email=spec["owner"][1], role="admin", job_title="Owner",
                 hourly_wage=0, password_hash=hash_password(DEMO_PASSWORD))
    db.add(owner)
    staff = []
    for name, role, title, wage in STAFF:
        u = User(cafe_id=cafe.id, name=name, email=f"{name.lower()}@{spec['slug'].replace('-', '')}.example", role=role,
                 job_title=title, hourly_wage=wage, password_hash=hash_password(DEMO_PASSWORD))
        db.add(u)
        staff.append(u)

    # Made-up suppliers, each delivering some of the ingredients.
    suppliers = {}
    for sname, phone, goods in SUPPLIERS:
        sup = Supplier(cafe_id=cafe.id, name=sname, phone=phone, email=f"orders@{sname.lower().replace(' ', '')}.example")
        db.add(sup)
        for good in goods:
            suppliers[good] = sup
    db.flush()
    ingredients = {}
    for name, (unit, cost, life) in INGREDIENTS.items():
        g = Ingredient(cafe_id=cafe.id, name=name, unit=unit, cost_per_unit=cost, shelf_life_days=life,
                       supplier_id=suppliers[name].id if name in suppliers else None)
        db.add(g)
        ingredients[name] = g
    db.flush()

    items = {}
    for n, (name, cat, price, desc, recipe, photo, baked) in enumerate(MENU):
        diet, allergens = DIET[name]
        item = MenuItem(cafe_id=cafe.id, name=name, category=cat, price=price, description=desc,
                        photo=(photo if photo.startswith("/") else library_photo(photo)) if photo else library_photo(ITEM_PHOTOS.get(name, "")),
                        batch_baked=baked, sort=n,
                        diet=diet, allergens=allergens, options=ITEM_OPTIONS.get(name, []))
        for ing, qty in recipe.items():
            item.recipe.append(RecipeLine(ingredient=ingredients[ing], quantity=qty))
        db.add(item)
        items[name] = item
    tables = [CafeTable(cafe_id=cafe.id, number=n, seats=s, token=secrets.token_urlsafe(12))
              for n, s in enumerate([2, 2, 4, 4, 4, 6, 2, 4, 8, 2], start=1)]
    db.add_all(tables)
    db.flush()

    unit_cost = {name: sum(qty * INGREDIENTS[ing][1] for ing, qty in MENU[i][4].items()) for i, name in
                 enumerate(m[0] for m in MENU)}
    use = {name: 0.0 for name in INGREDIENTS}  # ingredient use over the last 7 days, to size stock

    order_id = (db.scalar(text("SELECT COALESCE(MAX(id), 0) FROM orders")) or 0) + 1
    line_id = (db.scalar(text("SELECT COALESCE(MAX(id), 0) FROM order_lines")) or 0) + 1
    orders, lines = [], []
    now = datetime.now()
    close_hour = int(spec["close"][:2]) or 24
    for back in range(HISTORY_DAYS, -1, -1):
        day = today - timedelta(days=back)
        trend = 1 + (HISTORY_DAYS - back) * 0.0012
        season = 1 + 0.05 * math.sin((day.timetuple().tm_yday / 365) * 2 * math.pi)
        raised = back < 60
        first_hour = int(spec["open"][:2]) if spec.get("open") else (8 if day.weekday() < 5 else 9)
        for hour in range(first_hour, max(close_hour, 23)):
            shape = HOURLY.get(hour, .3 if hour < 24 else .2)
            mean = spec["base"] / 11 * shape * WEEKDAY[day.weekday()] * trend * season
            count = sum(1 for _ in range(int(mean * 3)) if rng.random() < 1 / 3)
            weights = dict(DAYPART[_daypart(hour)])
            keep_raised = 1.1 ** ELASTICITY  # after the 10% rise, about 11% fewer of those items sell
            for _ in range(count):
                at = datetime.combine(day, time(hour % 24, rng.randrange(60), rng.randrange(60)))
                if hour >= 24:
                    at += timedelta(days=1)
                if at > now:
                    continue
                basket = {_pick(rng, weights): 1}
                for second, p in PAIRS.get(next(iter(basket)), []):
                    if rng.random() < p:
                        basket[second] = basket.get(second, 0) + 1
                if rng.random() < .25:
                    extra = rng.choice(list(items))
                    basket[extra] = basket.get(extra, 0) + 1
                if rng.random() < .2:
                    k = next(iter(basket))
                    basket[k] += 1
                if raised:
                    basket = {k: v for k, v in basket.items() if k not in RAISED or rng.random() < keep_raised}
                    if not basket:
                        continue
                age = (now - at).total_seconds() / 60
                live = age < 45 and back == 0
                status = ("new" if age < 6 else "preparing" if age < 16 else "ready" if age < 24 else "served") if live else "served"
                paid = not live or rng.random() < .3
                table = rng.choice(tables)
                total = cost = 0.0
                for name, qty in basket.items():
                    price = MENU[[m[0] for m in MENU].index(name)][2] * (1.1 if raised and name in RAISED else 1)
                    price = round(price / 5) * 5
                    lines.append({"id": line_id, "order_id": order_id, "item_id": items[name].id, "name": name,
                                  "quantity": qty, "unit_price": price, "unit_cost": round(unit_cost[name], 2)})
                    line_id += 1
                    total += price * qty
                    cost += unit_cost[name] * qty
                    if back < 7:
                        for ing, q in MENU[[m[0] for m in MENU].index(name)][4].items():
                            use[ing] += q * qty
                orders.append({"id": order_id, "cafe_id": cafe.id, "table_id": table.id, "status": status,
                               "total": round(total, 2), "cost": round(cost, 2), "paid": paid,
                               "tax": round(total * 0.05 / 1.05, 2), "amount_paid": round(total, 2) if paid else 0,
                               "ready_at": at + timedelta(minutes=rng.randint(6, 17)) if status in ("ready", "served") else None,
                               "kind": "table", "discount": 0, "discount_note": "", "customer_name": "", "customer_phone": "",
                               "payment_method": rng.choice(["upi", "upi", "upi", "card", "cash"]) if paid else "",
                               "note": "", "created_at": at, "updated_at": at + timedelta(minutes=12),
                               "paid_at": at + timedelta(minutes=rng.randint(25, 70)) if paid else None})
                order_id += 1

        # Some waste every day: milk and buns past their date, a bake left at closing.
        if back > 0:
            for name, base_qty, reason in kit["waste"]:
                qty = max(0, rng.gauss(base_qty * (0.6 + back / HISTORY_DAYS * 0.5), base_qty * .3))
                if INGREDIENTS[name][0] == "pcs":
                    qty = round(qty)  # buns are thrown away whole
                if qty > 0:
                    unit, cost_u, _ = INGREDIENTS[name]
                    db.add(WasteLog(cafe_id=cafe.id, ingredient_id=ingredients[name].id, name=name,
                                    quantity=round(qty, 1), unit=unit, cost=round(qty * cost_u, 2),
                                    reason=reason, day=day))

    for chunk in range(0, len(orders), 5000):
        db.execute(insert(Order), orders[chunk:chunk + 5000])
    # A payment record for each paid order in the last week, so the day close-out and payments list have figures.
    week_ago = datetime.combine(today - timedelta(days=7), time.min)
    pays, counter = [], {}
    for o in orders:
        if o["paid"] and o["paid_at"] and o["paid_at"] >= week_ago:
            key = o["paid_at"].date()
            counter[key] = counter.get(key, 0) + 1
            pays.append({"cafe_id": cafe.id, "table_id": o["table_id"], "order_ids": [o["id"]], "amount": o["total"], "tax": o["tax"],
                         "method": o["payment_method"], "note": "", "receipt_no": f"{key:%y%m%d}-{counter[key]:03d}",
                         "receipt_token": secrets.token_urlsafe(16), "created_at": o["paid_at"], "stamped": False})
    for chunk in range(0, len(pays), 5000):
        db.execute(insert(Payment), pays[chunk:chunk + 5000])
    # Running costs that aren't stock: rent on the 1st, power mid-month, the odd repair.
    for back in range(HISTORY_DAYS, -1, -1):
        day = today - timedelta(days=back)
        if day.day == 1:
            db.add(Expense(cafe_id=cafe.id, day=day, category="rent", amount=spec["base"] * 600, note="Monthly rent"))
        if day.day == 15:
            db.add(Expense(cafe_id=cafe.id, day=day, category="utilities", amount=round(spec["base"] * 95 * rng.uniform(.9, 1.2)), note="Electricity and water"))
        if rng.random() < .03:
            db.add(Expense(cafe_id=cafe.id, day=day, category=rng.choice(["repairs", "supplies", "marketing"]),
                           amount=round(rng.uniform(800, 4500)), note=""))
    for chunk in range(0, len(lines), 5000):
        db.execute(insert(OrderLine), lines[chunk:chunk + 5000])

    # Stock on hand: about four days of use, with a few items running low and one close to its date.
    for name, g in ingredients.items():
        per_day = use[name] / 7
        g.stock = round(per_day * rng.uniform(2.5, 5.5), 1)
        g.reorder_level = round(per_day * 2, 1)
        life = g.shelf_life_days  # things that keep a day or two (batter, sambar) are made fresh
        g.batch_expires = today + timedelta(days=min(life, rng.randint(2, life)) if life >= 2 else life)
    for name, (expires_in, days_on_hand) in kit["tight"].items():
        ingredients[name].stock = round(use[name] / 7 * days_on_hand, 1)
        if expires_in is not None:
            ingredients[name].batch_expires = today + timedelta(days=expires_in)

    # Shifts for the last four weeks and the next two, and the clocked hours for the ones already worked:
    # people clock in a few minutes either side of the shift. All but the last three days are approved.
    shifts = []
    for back in range(-28, 15):
        day = today + timedelta(days=back)
        for i, u in enumerate(staff):
            if (day.toordinal() + i) % 6 == 0:
                continue
            start = 7 if i % 2 == 0 else 14
            sh = Shift(cafe_id=cafe.id, user=u, starts_at=datetime.combine(day, time(start)),
                       ends_at=datetime.combine(day, time(start + 8)))
            db.add(sh)
            shifts.append(sh)
            if back < 0:
                db.add(TimeEntry(cafe_id=cafe.id, user=u, approved=day < today - timedelta(days=3),
                                 clock_in=sh.starts_at + timedelta(minutes=rng.randint(-8, 6)),
                                 clock_out=sh.ends_at + timedelta(minutes=rng.randint(-4, 18))))
    for i, u in enumerate(staff):
        early = i % 2 == 0
        u.availability = [{"off": d == (i + 2) % 7, "from": "07:00" if early else "13:00", "to": "16:00" if early else "23:00"}
                          for d in range(7)]
    db.flush()
    db.add(LeaveRequest(cafe_id=cafe.id, user=staff[3], start=today + timedelta(days=9), end=today + timedelta(days=11),
                        reason="Family wedding"))
    offer = next(sh for sh in shifts if sh.user is staff[1] and sh.starts_at > datetime.now() + timedelta(days=2))
    db.flush()
    db.add(SwapRequest(cafe_id=cafe.id, shift_id=offer.id, from_user_id=staff[1].id))

    # A few bookings for the coming days.
    for d, h, name, guests in ((0, 19, "Ananya", 4), (0, 20, "Vikram", 2), (1, 18, "Zoya", 6), (2, 10, "Kiran", 2),
                               (3, 19, "Dev", 8)):
        starts = datetime.combine(today + timedelta(days=d), time(h))
        if starts > now:
            table = next(t for t in tables if t.seats >= guests)
            db.add(Reservation(cafe_id=cafe.id, table_id=table.id, name=name, guests=guests, starts_at=starts))
    db.commit()
    print(f"  {spec['name']}: {len(orders):,} orders over {HISTORY_DAYS} days")


DEMO_GUEST = ("Rhea Shetty", "rhea@guest.example", "98450 12345")


def add_demo_guest(db, cafe: Cafe) -> None:
    """A guest account at the cafe with a booking for tomorrow evening, so the guest login has something to show."""
    name, email, phone = DEMO_GUEST
    if db.scalar(select(Customer.id).where(Customer.cafe_id == cafe.id, Customer.email == email)):
        return
    guest = Customer(cafe_id=cafe.id, name=name, email=email, phone=phone, password_hash=hash_password(DEMO_PASSWORD))
    db.add(guest)
    db.flush()
    starts = datetime.combine(date.today() + timedelta(days=1), time(19))
    table = db.scalar(select(CafeTable).where(CafeTable.cafe_id == cafe.id, CafeTable.seats >= 4).order_by(CafeTable.number))
    if table:
        db.add(Reservation(cafe_id=cafe.id, table_id=table.id, name=name, phone=phone, guests=4, starts_at=starts,
                           customer_id=guest.id, token=secrets.token_urlsafe(12)))
    db.commit()


def _fix_sequences(db) -> None:
    if engine.dialect.name == "postgresql":
        for table in ("orders", "order_lines"):
            db.execute(text(f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), (SELECT COALESCE(MAX(id), 1) FROM {table}))"))
        db.commit()


def run(reset: bool = False) -> None:
    upgrade()
    with SessionLocal() as db:
        for spec in DEMO_CAFES:
            existing = db.scalar(select(Cafe).where(Cafe.slug == spec["slug"]))
            if existing and not reset:
                add_demo_guest(db, existing)  # added in v2.3, so older demo data gets it too
                continue
            if existing:
                for model in (OrderLine,):
                    db.execute(delete(model).where(model.order_id.in_(select(Order.id).where(Order.cafe_id == existing.id))))
                for model in (Expense, CloseOut, SwapRequest, LeaveRequest, TimeEntry, Payment, Order, WasteLog, StockCount, PurchaseOrder, Reservation,
                              Customer, Shift, User, CafeTable, MenuItem, Ingredient, Supplier):
                    db.execute(delete(model).where(model.cafe_id == existing.id))
                db.delete(existing)
                db.commit()
            print(f"Building demo cafe {spec['name']}...")
            build_cafe(db, spec)
            add_demo_guest(db, db.scalar(select(Cafe).where(Cafe.slug == spec["slug"])))
        _fix_sequences(db)


if __name__ == "__main__":
    run(reset="--reset" in sys.argv)
