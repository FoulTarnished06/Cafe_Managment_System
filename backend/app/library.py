"""The bundled photo library (frontend/public/library/library.json), starter photos and starter menus.

Every library photo is freely licensed from Wikimedia Commons and carries its photographer and licence,
so a cafe page can credit exactly the library photos it shows.
"""
import json
from functools import lru_cache

from .config import FRONTEND_DIST, ROOT_DIR

ALLERGENS = ("milk", "gluten", "nuts", "peanuts", "egg", "soy", "sesame", "mustard")
DIETS = ("veg", "egg", "non-veg")
LAYOUTS = ("photo-first", "menu-first", "magazine", "split", "one-screen",
           "gallery", "booking-first", "story-first", "broadsheet")  # the last four added in v2
SECTIONS = ("order", "menu", "story", "visit")


@lru_cache(maxsize=1)
def library() -> dict[str, dict]:
    """Library photos by the address they are served at."""
    for path in (FRONTEND_DIST / "library" / "library.json", ROOT_DIR / "frontend" / "public" / "library" / "library.json"):
        if path.exists():
            doc = json.loads(path.read_text(encoding="utf-8"))
            return {p["src"]: p for p in doc["photos"]}
    return {}


def credit_line(urls) -> str:
    """One line naming the photographers of the library photos among `urls`, with their licences."""
    lib = library()
    by_person: dict[str, set[str]] = {}
    for url in urls:
        p = lib.get(url)
        if p:
            by_person.setdefault(p["by"], set()).add(p["licence"])
    if not by_person:
        return ""
    names = [f"{name} ({', '.join(sorted(lic))})" for name, lic in sorted(by_person.items())]
    return "Photographs from Wikimedia Commons: " + "; ".join(names) + "."


def photo(pid: str) -> str:
    """The address of a library photo by its id, such as coffee-03."""
    for src, p in library().items():
        if p["id"] == pid:
            return src
    return ""


# A new cafe starts with these, so its page is never empty. The admin swaps them in the setup steps.
STARTER_HERO = ["coffee-10", "bakes-01", "tea-09"]
STARTER_STORY = ["counter-07", "rooms-04", "bakes-12", "outside-05"]


def starter_photos() -> tuple[list[str], list[str]]:
    hero = [s for s in (photo(p) for p in STARTER_HERO) if s]
    story = [s for s in (photo(p) for p in STARTER_STORY) if s]
    return hero, story


# Starter menus a new cafe can begin from and then edit: name, category, price, description, diet, allergens, photo id.
TEMPLATES = {
    "coffee-bar": ("Coffee bar", [
        ("Espresso", "Coffee", 140, "Double shot", "veg", [], "coffee-10"),
        ("Cappuccino", "Coffee", 180, "Double shot, steamed milk", "veg", ["milk"], "coffee-01"),
        ("Flat white", "Coffee", 190, "Double ristretto, thin milk", "veg", ["milk"], "coffee-02"),
        ("Pour-over", "Coffee", 240, "Single estate, made by hand", "veg", [], "coffee-16"),
        ("Iced latte", "Cold", 220, "Over ice, with milk", "veg", ["milk"], "coffee-08"),
        ("Cold brew", "Cold", 210, "Steeped for 16 hours", "veg", [], "coffee-07"),
        ("Hot chocolate", "Coffee", 200, "Dark chocolate, steamed milk", "veg", ["milk"], "coffee-09"),
        ("Almond croissant", "Bakes", 190, "Baked every morning", "veg", ["gluten", "milk", "nuts", "egg"], "bakes-01"),
        ("Carrot cake", "Bakes", 170, "Cream cheese icing", "egg", ["gluten", "milk", "egg", "nuts"], "bakes-10"),
    ]),
    "chai-snacks": ("Chai and snacks", [
        ("Masala chai", "Chai", 60, "Ginger and cardamom, brewed in the pot", "veg", ["milk"], "tea-09"),
        ("Kulhad chai", "Chai", 70, "Served in a clay cup", "veg", ["milk"], "tea-03"),
        ("Lemon tea", "Chai", 60, "Black tea, fresh lemon, honey", "veg", [], "tea-06"),
        ("Bun maska", "Snacks", 60, "Soft bun, salted butter", "veg", ["gluten", "milk"], "bakes-15"),
        ("Vada pav", "Snacks", 50, "Potato fritter in a bun, garlic chutney", "veg", ["gluten"], "plates-01"),
        ("Poha", "Snacks", 80, "Flattened rice, peanuts, sev", "veg", ["peanuts"], "plates-03"),
        ("Masala dosa", "Plates", 140, "Potato filling, sambar and chutney", "veg", ["mustard"], "plates-06"),
        ("Egg bhurji pav", "Plates", 130, "Spiced scrambled eggs, two buns", "egg", ["egg", "gluten", "milk"], "plates-12"),
    ]),
    "bakery": ("Bakery and coffee", [
        ("Almond croissant", "Bakes", 190, "Baked every morning", "veg", ["gluten", "milk", "nuts", "egg"], "bakes-01"),
        ("Chocolate cake", "Bakes", 180, "Dark chocolate, walnuts", "egg", ["gluten", "milk", "egg", "nuts"], "bakes-04"),
        ("Blueberry cake", "Bakes", 170, "Blueberries and crumble", "egg", ["gluten", "milk", "egg"], "bakes-05"),
        ("Banana cake", "Bakes", 160, "Layered, with caramel", "egg", ["gluten", "milk", "egg"], "bakes-06"),
        ("Glazed bun", "Bakes", 90, "Soft bun, sugar glaze", "veg", ["gluten", "milk"], "bakes-14"),
        ("Cappuccino", "Drinks", 180, "Double shot, steamed milk", "veg", ["milk"], "coffee-03"),
        ("Masala chai", "Drinks", 80, "Ginger and cardamom", "veg", ["milk"], "tea-01"),
    ]),
    "all-day": ("All-day kitchen", [
        ("Shakshuka", "Breakfast", 320, "Eggs baked in tomato and pepper, sourdough", "egg", ["egg", "gluten"], "plates-09"),
        ("Baked eggs and toast", "Breakfast", 280, "Two eggs, toast, chutney", "egg", ["egg", "gluten", "milk"], "plates-12"),
        ("Club sandwich", "Sandwiches", 340, "Chicken, egg, lettuce, toasted", "non-veg", ["gluten", "egg", "mustard"], "plates-15"),
        ("Paneer panini", "Sandwiches", 280, "Paneer, peppers, green chutney", "veg", ["gluten", "milk"], "plates-16"),
        ("Grilled cheese and soup", "Sandwiches", 300, "Tomato soup on the side", "veg", ["gluten", "milk"], "plates-17"),
        ("Masala dosa", "Plates", 180, "Potato filling, sambar and chutney", "veg", ["mustard"], "plates-07"),
        ("Cappuccino", "Drinks", 180, "Double shot, steamed milk", "veg", ["milk"], "coffee-05"),
        ("Iced coffee", "Drinks", 200, "Over ice", "veg", ["milk"], "coffee-06"),
    ]),
}
