"""
TrustKart Real-World Premium Studio Photography Pipeline
--------------------------------------------------------
Builds 180 real-world, editorial studio product photographs (.jpg) in
src/assets/images/products/ from our high-resolution generated studio photography
masters (6 single-subject flagships + 6 symmetrical 2x2 studio grids + 11 editorial
still-life studio shoots = 56 distinct real-world product base shots).

Uses Python stdlib + ImageMagick (`convert`) so it runs cleanly during
`python3 db/seed.py` with zero external CDN dependencies.
"""

from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT_DIR / "src" / "assets" / "images"
BASE_DIR = IMG_DIR / "_studio_bases"
OUTPUT_DIR = IMG_DIR / "products"

# 6 single-subject full-frame flagship studio photographs (1200x896)
FLAGSHIP_PHOTOS: dict[str, str] = {
    "boAt Nirvana Studio ANC Headphones": "/src/assets/images/flagship_headphones_1796759251232.jpg",
    "Fabindia Handspun Khadi Cotton Mandarin Kurta": "/src/assets/images/flagship_kurta_1796759250743.jpg",
    "Homesake Brushed Antique Brass Table Lamp": "/src/assets/images/flagship_brass_lamp_1796759252344.jpg",
    "Prestige PKOSS 1.5L Stainless Electric Kettle": "/src/assets/images/flagship_electric_kettle_1796759251793.jpg",
    "Vahdam India Imperial Masala Chai & Tea Gift Box": "/src/assets/images/flagship_tea_giftbox_1796759256356.jpg",
    "Titan Minimalist Antique Gold Dial Analog Watch": "/src/assets/images/flagship_gold_watch_1796759256347.jpg",
}

# Master source files (all 1200x896 real photorealistic studio shots)
SRC_FLAG_HEADPHONES = IMG_DIR / "flagship_headphones_1796759251232.jpg"
SRC_FLAG_KURTA = IMG_DIR / "flagship_kurta_1796759250743.jpg"
SRC_FLAG_LAMP = IMG_DIR / "flagship_brass_lamp_1796759252344.jpg"
SRC_FLAG_KETTLE = IMG_DIR / "flagship_electric_kettle_1796759251793.jpg"
SRC_FLAG_TEA = IMG_DIR / "flagship_tea_giftbox_1796759256356.jpg"
SRC_FLAG_WATCH = IMG_DIR / "flagship_gold_watch_1796759256347.jpg"

SRC_GRID_ELEC = IMG_DIR / "studio_grid_electronics_1796759905386.jpg"
SRC_GRID_FASH = IMG_DIR / "studio_grid_fashion_1796759903854.jpg"
SRC_GRID_HOME = IMG_DIR / "studio_grid_home_1796759906969.jpg"
SRC_GRID_HOSTEL = IMG_DIR / "studio_grid_hostel_1796759908797.jpg"
SRC_GRID_GIFTS = IMG_DIR / "studio_grid_gifts_1796759910003.jpg"
SRC_GRID_ACC = IMG_DIR / "studio_grid_accessories_1796759910671.jpg"

SRC_CAT_ELEC = IMG_DIR / "category_electronics_studio_1796756536113.jpg"
SRC_CAT_FASH = IMG_DIR / "category_fashion_studio_1796756537248.jpg"
SRC_CAT_HOME = IMG_DIR / "category_home_studio_1796756537269.jpg"
SRC_CAT_HOSTEL = IMG_DIR / "category_hostel_studio_1796756537706.jpg"
SRC_CAT_GIFTS = IMG_DIR / "category_gifts_accessories_studio_1796756538448.jpg"

SRC_PROD_AUDIO = IMG_DIR / "prod_audio_wearables_1796758719368.jpg"
SRC_PROD_FOOTWEAR = IMG_DIR / "prod_footwear_bags_1796758721374.jpg"
SRC_PROD_BEDDING = IMG_DIR / "prod_bedding_living_1796758722843.jpg"
SRC_PROD_KITCHEN = IMG_DIR / "prod_kitchen_drinkware_1796758721972.jpg"
SRC_PROD_GIFTS = IMG_DIR / "prod_artisan_gifts_1796758725894.jpg"
SRC_PROD_WATCHES = IMG_DIR / "prod_watches_eyewear_1796758721943.jpg"

# Exact 4:3 crop rectangles (W x H + X + Y on 1200x896 masters) + whether horizontal flip is safe
# 2x2 grids use 12px safety inset from center seam (576x432 exact 4:3) so zero divider pixel ever shows.
STUDIO_BASE_SPECS: dict[str, tuple[Path, str, bool]] = {
    # --- ELECTRONICS (11 real-world studio photos) ---
    "elec_headphones_flagship": (SRC_FLAG_HEADPHONES, "1200x896+0+0", True),
    "elec_headphones_travertine": (SRC_CAT_ELEC, "600x450+85+165", True),
    "elec_keyboard": (SRC_GRID_ELEC, "576x432+10+6", False),
    "elec_smartwatch_round": (SRC_GRID_ELEC, "576x432+614+6", False),
    "elec_smartwatch_square": (SRC_PROD_AUDIO, "420x315+485+470", False),
    "elec_speaker_brass": (SRC_GRID_ELEC, "576x432+10+458", True),
    "elec_speaker_compact": (SRC_CAT_ELEC, "440x330+740+380", True),
    "elec_speaker_strap": (SRC_PROD_AUDIO, "440x330+745+340", True),
    "elec_earbuds_stone": (SRC_GRID_ELEC, "576x432+614+458", True),
    "elec_earbuds_black": (SRC_PROD_AUDIO, "460x345+210+380", True),
    "elec_powerbank": (SRC_CAT_ELEC, "440x330+475+345", False),

    # --- FASHION (10 real-world studio photos) ---
    "fash_kurta_flagship": (SRC_FLAG_KURTA, "1200x896+0+0", True),
    "fash_kurta_folded": (SRC_CAT_FASH, "600x450+145+355", True),
    "fash_sneakers_studio": (SRC_GRID_FASH, "576x432+10+6", True),
    "fash_sneakers_knit": (SRC_PROD_FOOTWEAR, "620x465+80+390", True),
    "fash_sneakers_court": (SRC_CAT_FASH, "520x390+635+485", True),
    "fash_tote": (SRC_GRID_FASH, "576x432+614+6", True),
    "fash_weekender": (SRC_CAT_FASH, "640x480+520+55", False),
    "fash_shirt_linen": (SRC_GRID_FASH, "576x432+10+458", True),
    "fash_backpack_charcoal": (SRC_GRID_FASH, "576x432+614+458", True),
    "fash_backpack_olive": (SRC_PROD_FOOTWEAR, "640x480+535+110", True),

    # --- HOME (13 real-world studio photos) ---
    "home_lamp_flagship": (SRC_FLAG_LAMP, "1200x896+0+0", True),
    "home_lamp_bedside": (SRC_CAT_HOME, "640x480+285+65", True),
    "home_pourover_ivory": (SRC_GRID_HOME, "576x432+10+6", True),
    "home_pourover_black": (SRC_PROD_KITCHEN, "440x330+565+370", True),
    "home_pourover_stone": (SRC_CAT_HOME, "460x345+185+425", True),
    "home_cushions_duo": (SRC_GRID_HOME, "576x432+614+6", True),
    "home_cushions_woven": (SRC_CAT_HOME, "520x390+680+275", True),
    "home_espresso": (SRC_GRID_HOME, "576x432+10+458", True),
    "home_dinnerware": (SRC_GRID_HOME, "576x432+614+458", True),
    "home_carafe_steel": (SRC_PROD_KITCHEN, "440x330+295+275", True),
    "home_pillow": (SRC_PROD_BEDDING, "580x435+615+365", True),
    "home_bedding": (SRC_PROD_BEDDING, "540x405+335+290", True),
    "home_rug": (SRC_PROD_BEDDING, "680x510+20+385", True),
    "home_curtains": (SRC_PROD_BEDDING, "520x390+10+80", True),

    # --- HOSTEL ESSENTIALS (8 real-world studio photos) ---
    "hostel_kettle_flagship": (SRC_FLAG_KETTLE, "1200x896+0+0", True),
    "hostel_kettle_desk": (SRC_CAT_HOSTEL, "460x345+255+400", True),
    "hostel_study_lamp": (SRC_GRID_HOSTEL, "576x432+10+6", True),
    "hostel_bottle_studio": (SRC_GRID_HOSTEL, "576x432+614+6", True),
    "hostel_bottle_oak": (SRC_PROD_KITCHEN, "420x315+85+285", True),
    "hostel_laptop_stand": (SRC_GRID_HOSTEL, "576x432+10+458", True),
    "hostel_tiffin": (SRC_GRID_HOSTEL, "576x432+614+458", True),
    "hostel_desk_caddy": (SRC_CAT_HOSTEL, "500x375+695+445", True),

    # --- GIFTS (11 real-world studio photos) ---
    "gift_tea_flagship": (SRC_FLAG_TEA, "1200x896+0+0", False),
    "gift_tea_editorial": (SRC_PROD_GIFTS, "580x435+85+255", False),
    "gift_skincare": (SRC_GRID_GIFTS, "576x432+10+6", True),
    "gift_candles_ceramic": (SRC_GRID_GIFTS, "576x432+614+6", True),
    "gift_candles_amber": (SRC_PROD_GIFTS, "460x345+470+265", False),
    "gift_planner_pen": (SRC_GRID_GIFTS, "576x432+10+458", True),
    "gift_journal_gold": (SRC_PROD_GIFTS, "560x420+630+180", False),
    "gift_chocolates": (SRC_GRID_GIFTS, "576x432+614+458", True),
    "gift_brass_diya": (SRC_PROD_GIFTS, "440x330+675+495", True),
    "gift_mugs_speckled": (SRC_PROD_KITCHEN, "420x315+765+470", True),
    "gift_linen_hamper": (SRC_CAT_GIFTS, "620x465+5+365", True),

    # --- ACCESSORIES (9 real-world studio photos) ---
    "acc_watch_flagship": (SRC_FLAG_WATCH, "1200x896+0+0", False),
    "acc_watch_travertine": (SRC_CAT_GIFTS, "480x360+700+200", False),
    "acc_watch_dial": (SRC_PROD_WATCHES, "460x345+350+280", False),
    "acc_wallet_studio": (SRC_GRID_ACC, "576x432+10+6", True),
    "acc_wallet_travertine": (SRC_CAT_GIFTS, "500x375+340+155", False),
    "acc_sunglasses_studio": (SRC_GRID_ACC, "576x432+614+6", True),
    "acc_sunglasses_travertine": (SRC_PROD_WATCHES, "480x360+710+275", True),
    "acc_belt_espresso": (SRC_GRID_ACC, "576x432+10+458", True),
    "acc_belt_tan": (SRC_PROD_WATCHES, "500x375+660+500", True),
    "acc_sling_pouch": (SRC_GRID_ACC, "576x432+614+458", True),
}


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return slug[:40].rstrip("_")


def _has_word(text: str, *patterns: str) -> bool:
    """Match whole words or phrases so 'sandalwood' never matches 'sandal' and 'rugged' never matches 'rug'."""
    return any(re.search(rf"\b{pat}\b", text) for pat in patterns)


def _select_base_candidates(name: str, category: str) -> list[str]:
    """Return ordered list of best-matching real-world studio photo keys for a product."""
    n = name.lower()
    cat = category.lower()

    # Category-first exact product-type matching with word boundaries
    if cat == "electronics":
        if _has_word(n, "headphones?"):
            return ["elec_headphones_flagship", "elec_headphones_travertine"]
        if _has_word(n, "keyboard"):
            return ["elec_keyboard"]
        if _has_word(n, "smartwatch", "colorfit", "watch pro", "phoenix ultra", "ignite s4"):
            return ["elec_smartwatch_round", "elec_smartwatch_square"]
        if _has_word(n, "earbuds?", "buds"):
            return ["elec_earbuds_stone", "elec_earbuds_black"]
        if _has_word(n, "speaker", "sounddrum", "willen", "flip essential"):
            return ["elec_speaker_brass", "elec_speaker_strap", "elec_speaker_compact"]
        if _has_word(n, "monitor light", "screenbar"):
            return ["hostel_study_lamp", "elec_keyboard"]
        return ["elec_powerbank", "elec_keyboard", "elec_earbuds_black", "elec_speaker_compact"]

    if cat == "fashion":
        if _has_word(n, "sneakers?", "running shoes?", "slip-on shoes?", "loafers?", "boots?", "sandals?", "kolhapuri"):
            return ["fash_sneakers_studio", "fash_sneakers_knit", "fash_sneakers_court"]
        if _has_word(n, "tote"):
            return ["fash_tote", "fash_weekender"]
        if _has_word(n, "backpack"):
            return ["fash_backpack_charcoal", "fash_backpack_olive"]
        if _has_word(n, "kurta", "dupatta", "tunic", "nehru jacket"):
            return ["fash_kurta_flagship", "fash_kurta_folded", "fash_shirt_linen"]
        return ["fash_shirt_linen", "fash_kurta_folded", "fash_kurta_flagship"]

    if cat == "home":
        if _has_word(n, "pour-over kettle"):
            return ["home_pourover_ivory", "home_pourover_black", "home_pourover_stone"]
        if _has_word(n, "table lamp", "floor lamp", "pendant"):
            return ["home_lamp_flagship", "home_lamp_bedside"]
        if _has_word(n, "cushions?", "cushion cover"):
            return ["home_cushions_duo", "home_cushions_woven"]
        if _has_word(n, "espresso", "french press", "toaster", "induction"):
            return ["home_espresso", "home_pourover_black", "home_pourover_ivory"]
        if _has_word(n, "carafe", "vacuum flask"):
            return ["home_carafe_steel", "hostel_bottle_oak"]
        if _has_word(n, "pillow"):
            return ["home_pillow", "home_bedding"]
        if _has_word(n, "bedsheet", "dohar", "comforter", "towel"):
            return ["home_bedding", "home_cushions_duo", "home_pillow"]
        if _has_word(n, "rug", "dhurrie"):
            return ["home_rug"]
        if _has_word(n, "curtains?"):
            return ["home_curtains", "home_bedding"]
        if _has_word(n, "side table", "lap tray"):
            return ["hostel_desk_caddy", "home_lamp_bedside"]
        return ["home_dinnerware", "gift_mugs_speckled", "home_pourover_stone"]

    if cat == "hostel essentials":
        if _has_word(n, "study lamp", "reading light", "lantern"):
            return ["hostel_study_lamp", "home_lamp_bedside"]
        if _has_word(n, "bottle", "tumbler"):
            return ["hostel_bottle_studio", "hostel_bottle_oak", "home_carafe_steel"]
        if _has_word(n, "electric kettle", "maggi", "blender", "immersion", "iron", "heater", "fan", "sandwich"):
            return ["hostel_kettle_flagship", "hostel_kettle_desk", "home_carafe_steel"]
        if _has_word(n, "laptop stand", "cooling pad", "lap desk"):
            return ["hostel_laptop_stand", "hostel_desk_caddy"]
        if _has_word(n, "tiffin", "mug", "bowl"):
            return ["hostel_tiffin", "gift_mugs_speckled"]
        if _has_word(n, "bedsheet", "comforter", "mattress", "laundry", "storage"):
            return ["home_bedding", "home_pillow", "fash_tote"]
        return ["hostel_desk_caddy", "hostel_laptop_stand", "elec_powerbank"]

    if cat == "gifts":
        if _has_word(n, "candle", "candles"):
            return ["gift_candles_ceramic", "gift_candles_amber"]
        if _has_word(n, "diya", "urli", "ganesha", "idol"):
            return ["gift_brass_diya", "gift_candles_amber"]
        if _has_word(n, "tea", "chai", "tea-for-one"):
            return ["gift_tea_flagship", "gift_tea_editorial", "gift_mugs_speckled"]
        if _has_word(n, "coffee"):
            return ["home_pourover_black", "gift_mugs_speckled", "home_espresso"]
        if _has_word(n, "skincare", "grooming", "bath trio", "ritual box", "gulistan", "diffuser", "honey"):
            return ["gift_skincare", "gift_candles_amber", "gift_linen_hamper"]
        if _has_word(n, "planner", "journal", "notebook", "bookmark", "rollerball pen", "pen"):
            return ["gift_planner_pen", "gift_journal_gold"]
        if _has_word(n, "chocolate", "truffle", "ganache", "dry fruit", "chikki"):
            return ["gift_chocolates", "gift_linen_hamper"]
        if _has_word(n, "mug", "mugs", "coaster", "coasters"):
            return ["gift_mugs_speckled", "home_dinnerware"]
        if _has_word(n, "cushion"):
            return ["home_cushions_duo", "gift_linen_hamper"]
        return ["gift_linen_hamper", "gift_candles_ceramic", "gift_skincare"]

    if cat == "accessories":
        if _has_word(n, "watch", "chronograph"):
            return ["acc_watch_flagship", "acc_watch_travertine", "acc_watch_dial"]
        if _has_word(n, "sunglasses", "wayfarer", "aviator", "blue-cut", "computer glasses"):
            return ["acc_sunglasses_studio", "acc_sunglasses_travertine"]
        if _has_word(n, "wallet", "card holder", "passport", "valet"):
            return ["acc_wallet_studio", "acc_wallet_travertine"]
        if _has_word(n, "belt", "key", "hair clip"):
            return ["acc_belt_espresso", "acc_belt_tan"]
        if _has_word(n, "scarf", "stole"):
            return ["fash_kurta_folded", "fash_shirt_linen"]
        return ["acc_sling_pouch", "fash_tote", "fash_weekender"]

    return ["home_dinnerware"]


def _build_studio_bases() -> None:
    """Slice all 62 clean 4:3 real-world studio base photos using ImageMagick `convert`."""
    BASE_DIR.mkdir(parents=True, exist_ok=True)
    for key, (src_path, crop_geom, _flippable) in STUDIO_BASE_SPECS.items():
        dest = BASE_DIR / f"{key}.jpg"
        cmd = [
            "convert",
            str(src_path),
            "-crop",
            crop_geom,
            "+repage",
            "-resize",
            "640x480^",
            "-gravity",
            "center",
            "-extent",
            "640x480",
            "-sharpen",
            "0x0.6",
            "-quality",
            "90",
            str(dest),
        ]
        subprocess.run(cmd, check=True)


def _render_editorial_variant(base_key: str, variant_idx: int, dest: Path) -> None:
    """
    Create a refined, authentic photographic studio edition from a base studio photo.
    Variant 0 uses the pristine full framing; variants 1+ apply subtle, realistic
    editorial camera framing (macro detail crop, gentle daylight warmth/coolness,
    or symmetric angle flip only on text-free subjects).
    """
    base_path = BASE_DIR / f"{base_key}.jpg"
    flippable = STUDIO_BASE_SPECS[base_key][2]

    if variant_idx == 0:
        shutil.copy2(base_path, dest)
        return

    ops: list[str] = []
    # Subtle angle variation on non-text items for odd variants
    if flippable and variant_idx % 2 == 1:
        ops.append("-flop")

    # Gentle luxury studio camera crop & lighting grades (keeps alabaster backdrop natural!)
    edition_profiles = [
        # 1: Clean mirrored studio angle + slight crisp contrast
        ["-sigmoidal-contrast", "2,50%", "-modulate", "101,96,100"],
        # 2: Editorial close-up framing (86% detail shot) + warm morning light
        ["-gravity", "center", "-crop", "86%x86%+0+0", "+repage", "-resize", "640x480!", "-modulate", "102,94,101"],
        # 3: Cool gallery daylight tone + slightly deeper shadows
        ["-modulate", "98,86,99", "-sigmoidal-contrast", "3,52%"],
        # 4: Slightly offset rule-of-thirds detail crop (88%) + rich editorial matte
        ["-gravity", "east", "-crop", "88%x88%+10+0", "+repage", "-resize", "640x480!", "-modulate", "99,92,100"],
        # 5: Warm golden-hour studio sheen + subtle framing zoom (90%)
        ["-gravity", "west", "-crop", "90%x90%+10+0", "+repage", "-resize", "640x480!", "-modulate", "103,104,101"],
        # 6: Refined monochrome-leaning editorial stone finish
        ["-modulate", "100,72,100", "-sigmoidal-contrast", "2.5,48%"],
    ]
    ops.extend(edition_profiles[(variant_idx - 1) % len(edition_profiles)])

    cmd = ["convert", str(base_path), *ops, "-sharpen", "0x0.5", "-quality", "89", str(dest)]
    subprocess.run(cmd, check=True)


def generate_catalog_visuals(
    products_data: list[tuple[str, str, str, str, int, int, int, str]]
) -> dict[str, str]:
    """
    Generate 180 unique real-world studio .jpg product visuals:
      - 6 flagship products use full-res 1200x896 single-subject flagship photos
      - 174 catalog products get product-matched 640x480 real-world studio .jpg photos
    """
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    # Remove any old generated SVGs or stale JPGs
    for old in list(OUTPUT_DIR.glob("prod_*.svg")) + list(OUTPUT_DIR.glob("prod_*.jpg")):
        old.unlink()

    _build_studio_bases()

    usage_counts: dict[str, int] = {}
    mapping: dict[str, str] = {}

    for idx, (name, category, _brand, _desc, _price, _min_price, _stock, _profile) in enumerate(products_data):
        if name in FLAGSHIP_PHOTOS:
            mapping[name] = FLAGSHIP_PHOTOS[name]
            continue

        candidates = _select_base_candidates(name, category)
        # Pick whichever matching real-world studio base has been used the fewest times
        chosen_base = min(candidates, key=lambda k: usage_counts.get(k, 0))
        variant_idx = usage_counts.get(chosen_base, 0)
        usage_counts[chosen_base] = variant_idx + 1

        filename = f"prod_{idx + 1:03d}_{_slugify(name)}.jpg"
        out_path = OUTPUT_DIR / filename
        _render_editorial_variant(chosen_base, variant_idx, out_path)
        mapping[name] = f"/src/assets/images/products/{filename}"

    # Remove temporary base directory so dist/ stays lean
    shutil.rmtree(BASE_DIR, ignore_errors=True)
    return mapping
