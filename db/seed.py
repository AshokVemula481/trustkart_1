"""
TrustKart Database Seeder (SQLite default fallback + MySQL support via .env)
---------------------------------------------------------------------------
Seeds:
  - 180 realistic Indian-market products across 6 categories (30 per category)
    with INR pricing, descriptions, stock, product-matched studio photography,
    hidden min_price, and 5 flagship 3D/AR .glb models.
  - 44 realistic Indian reviewer accounts (aged accounts + newly-created spam accounts).
  - 850+ reviews containing both authentic detailed feedback and deliberately
    engineered fake reviews (burst posting, brand-new accounts, repetitive generic
    praise, extreme ratings) to train and evaluate the fake-review ML classifier.
  - 30+ historical orders across 30 days for Admin Demand Forecast & Top Sellers.
  - Co-view / co-purchase interaction clusters for Item-Item Collaborative Filtering.

Usage:
  python3 db/seed.py
"""

from __future__ import annotations

import os
import random
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_SQLITE_PATH = ROOT_DIR / "db" / "trustkart.db"

import sys

if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.generate_product_images import FLAGSHIP_PHOTOS, generate_catalog_visuals

# Fallback images per category (single-subject flagship studio photographs)
CATEGORY_FALLBACK_IMAGES = {
    "electronics": FLAGSHIP_PHOTOS["boAt Nirvana Studio ANC Headphones"],
    "fashion": FLAGSHIP_PHOTOS["Fabindia Handspun Khadi Cotton Mandarin Kurta"],
    "home": FLAGSHIP_PHOTOS["Homesake Brushed Antique Brass Table Lamp"],
    "hostel essentials": FLAGSHIP_PHOTOS["Prestige PKOSS 1.5L Stainless Electric Kettle"],
    "gifts": FLAGSHIP_PHOTOS["Vahdam India Imperial Masala Chai & Tea Gift Box"],
    "accessories": FLAGSHIP_PHOTOS["Titan Minimalist Antique Gold Dial Analog Watch"],
}

# Tier 3: Free Khronos glTF-Sample-Assets .glb 3D models for 5 flagship products
MODEL_3D_URLS = {
    "Neeman's Cotton Classic Everyday Sneakers": "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/MaterialsVariantsShoe/glTF-Binary/MaterialsVariantsShoe.glb",
    "Cello Puro Matte Forest Insulated Bottle 1L": "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/WaterBottle/glTF-Binary/WaterBottle.glb",
    "Homesake Brushed Antique Brass Table Lamp": "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Lantern/glTF-Binary/Lantern.glb",
    "Zebronics Sound Feast 80 Portable Speaker": "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/BoomBox/glTF-Binary/BoomBox.glb",
    "Lenskart Vincent Chase Polarized Tortoise Sunglasses": "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/SunglassesKhronos/glTF-Binary/SunglassesKhronos.glb",
}


def load_env_file() -> None:
    """Minimal .env parser so seed.py runs using only Python stdlib."""
    env_path = ROOT_DIR / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


# 180 realistic Indian-market products across 6 categories (exactly 30 per category)
# Tuple format: (name, category, brand, description, price_inr, min_price_inr, stock, fake_profile)
# fake_profile: "clean" (~0-10% fake), "mixed" (~25-40% fake), "suspicious" (~65-80% fake)
PRODUCTS_DATA = [
    # =========================================================================
    # ELECTRONICS (30)
    # =========================================================================
    ("boAt Nirvana Studio ANC Headphones", "electronics", "boAt", "Over-ear hybrid active noise-cancelling headphones with 45-hour playback, plush memory-foam cushions, dual pairing, and USB-C fast charge tailored for Indian commutes and study sessions.", 3499, 2850, 28, "clean"),
    ("Portronics Hydra 10 Wireless Mechanical Keyboard", "electronics", "Portronics", "Compact 68-key tactile mechanical keyboard supporting Bluetooth 5.0 and 2.4GHz dongle. Ideal for B.Tech coding labs, multi-device switching, and late-night assignments.", 2699, 2200, 19, "clean"),
    ("Noise ColorFit Pro 5 Matte Smartwatch", "electronics", "Noise", "1.85-inch AMOLED display smartwatch with Bluetooth calling, SpO2 tracking, 7-day battery backup, and IP68 sweat resistance for daily workouts.", 3999, 3250, 34, "mixed"),
    ("Mi 20000mAh 33W Pocket Power Bank Pro", "electronics", "Xiaomi", "High-density lithium-polymer power bank with triple output ports, 33W SonicCharge Type-C PD support for phones and tablets, and 12-layer Indian voltage surge protection.", 2199, 1850, 42, "clean"),
    ("Zebronics Sound Feast 80 Portable Speaker", "electronics", "Zebronics", "16W matte-fabric Bluetooth speaker with deep bass passive radiator, 12-hour playtime, splash-proof mesh body, and built-in mic for group calls.", 1899, 1480, 22, "suspicious"),
    ("Ambrane AeroSync Qi2 Magnetic Charger Stand", "electronics", "Ambrane", "Foldable 15W magnetic wireless charging pad crafted in brushed aluminum. Keeps study desks tangle-free and includes a braided 1.5m USB-C cable.", 1499, 1180, 31, "mixed"),
    ("Logitech M331 Silent Plus Wireless Mouse", "electronics", "Logitech", "Contoured right-hand wireless optical mouse with 90% noise-reduced clicks and 24-month AA battery life, built for quiet college libraries and shared hostel rooms.", 1295, 1050, 45, "clean"),
    ("Boult Audio Z40 Pro Low-Latency Earbuds", "electronics", "Boult", "True wireless earbuds featuring quad-mic ENC for noisy streets, 60-hour total case backup, and 45ms gaming mode.", 1399, 1020, 7, "suspicious"),
    ("Sony WH-CH520 Lightweight Wireless Headphones", "electronics", "Sony", "50-hour battery on-ear Bluetooth headphones with DSEE sound upscaling, multipoint connection, and crisp microphone for online classes.", 4490, 3750, 26, "clean"),
    ("OnePlus Nord Buds 3 Pro ANC Earbuds", "electronics", "OnePlus", "49dB adaptive active noise-cancellation earbuds with 12.4mm titanized drivers, dual-device switching, and 44-hour case battery.", 2999, 2450, 33, "clean"),
    ("JBL Flip Essential 2 Waterproof Bluetooth Speaker", "electronics", "JBL", "20W racetrack-driver portable Bluetooth speaker with IPX7 waterproof fabric shell and 10 hours of punchy outdoor sound.", 6499, 5350, 18, "clean"),
    ("Anker Nano 65W GaN 3-Port Fast Charger", "electronics", "Anker", "Ultra-compact Gallium Nitride wall adapter capable of charging a MacBook Air, Android phone, and earbuds simultaneously with Indian BIS certification.", 3299, 2700, 29, "clean"),
    ("TP-Link Archer C6 Dual-Band Gigabit Wi-Fi Router", "electronics", "TP-Link", "AC1200 dual-band MU-MIMO router with 4 external antennas and WPA3 security for stable apartment and PG broadband.", 2499, 2050, 37, "clean"),
    ("SanDisk Extreme 1TB Portable NVMe SSD", "electronics", "SanDisk", "Pocket-sized rugged external SSD delivering up to 1050MB/s read speeds with IP65 dust/water protection for project backups and video editing.", 9499, 8100, 16, "clean"),
    ("Realme Buds Air 6 Pro Hi-Res Earbuds", "electronics", "Realme", "Coaxial dual-driver TWS earbuds with LDAC Hi-Res audio certification, 50dB smart ANC, and 360-degree spatial sound.", 4299, 3550, 24, "mixed"),
    ("CMF by Nothing Watch Pro 2 Bezel Smartwatch", "electronics", "CMF", "1.32-inch AMOLED circular smartwatch with interchangeable aluminum bezel, built-in multi-system GPS, and 11-day typical battery.", 4999, 4150, 21, "clean"),
    ("BenQ ScreenBar LED Monitor Light Bar", "electronics", "BenQ", "Asymmetric optical desk light bar that clips onto monitors with zero screen glare and auto-dimming ambient sensor for coding.", 8990, 7500, 11, "clean"),
    ("Stuffcool Click 10000mAh Magnetic Power Bank", "electronics", "Stuffcool", "Slim BIS-certified 20W PD + 15W MagSafe compatible power bank with built-in kickstand for hands-free train journeys.", 2499, 1990, 35, "clean"),
    ("Logitech C270 HD 720p Noise-Reducing Webcam", "electronics", "Logitech", "Plug-and-play USB webcam with RightLight 2 auto-correction and clear built-in mic built for placement interviews and viva calls.", 1895, 1520, 40, "clean"),
    ("Kreo Hive 75 Hot-Swappable Mechanical Keyboard", "electronics", "Kreo", "75% gasket-mounted mechanical keyboard with rotary volume knob, PBT double-shot keycaps, and smooth linear switches.", 3199, 2580, 23, "clean"),
    ("Sennheiser HD 400S Foldable Wired Headphones", "electronics", "Sennheiser", "Closed-back around-ear studio headphones with detachable tangle-free 3.5mm cable and balanced warm acoustic signature.", 3990, 3290, 19, "clean"),
    ("Cosmic Byte Firestorm Lightweight Gaming Mouse", "electronics", "Cosmic Byte", "66g honeycomb optical mouse with Pixart 3327 sensor, paracord cable, and crisp Huano switches for fast responsiveness.", 1199, 920, 38, "mixed"),
    ("Belkin 7-in-1 USB-C Multiport Hub Adapter", "electronics", "Belkin", "Aluminum USB-C hub adding 4K HDMI, 100W PD pass-through, SD/microSD readers, and twin USB-A 3.0 ports for ultrabooks.", 3699, 3050, 27, "clean"),
    ("Marshall Willen Compact Bluetooth Speaker", "electronics", "Marshall", "Pocket-sized signature Marshall acoustic speaker with rugged IP67 dust/water resistance, mounting strap, and 15+ hours playtime.", 8499, 7100, 14, "clean"),
    ("Fire-Boltt Phoenix Ultra Stainless Smartwatch", "electronics", "Fire-Boltt", "Round metallic dial calling smartwatch with 120+ sports modes, voice assistant shortcut, and quick magnetic charge.", 1799, 1320, 44, "suspicious"),
    ("HP X200 Wireless Contoured Optical Mouse", "electronics", "HP", "Dependable 2.4GHz ambidextrous wireless mouse with 1600 DPI tracking and 18-month single-AA battery endurance.", 699, 540, 58, "clean"),
    ("Portronics SoundDrum P 20W Portable Speaker", "electronics", "Portronics", "Cylindrical 20W stereo Bluetooth speaker with USB flash drive playback, Type-C charging, and 7-hour room-filling sound.", 1799, 1420, 29, "mixed"),
    ("Philips BT3231 Smart Beard Trimmer", "electronics", "Philips", "Self-sharpening titanium-coated blades with 20 lock-in length settings and 60 minutes of cordless grooming per charge.", 1695, 1380, 41, "clean"),
    ("Casio FX-991CW ClassWiz Scientific Calculator", "electronics", "Casio", "High-resolution 4-gradation display engineering calculator supporting matrices, calculus, stats, and 540+ B.Tech exam functions.", 1595, 1320, 52, "clean"),
    ("Crossbeats Ignite S4 Max Curved Smartwatch", "electronics", "Crossbeats", "Edge-to-edge curved AMOLED display smartwatch with health tracking, split-screen shortcuts, and wireless charging puck.", 2499, 1890, 25, "suspicious"),

    # =========================================================================
    # FASHION (30)
    # =========================================================================
    ("Fabindia Handspun Khadi Cotton Mandarin Kurta", "fashion", "Fabindia", "Breathable 100% handspun ivory khadi cotton kurta with wooden buttons and clean mandarin collar. Comfortable through warm North Indian summers and festive college events.", 1890, 1550, 24, "clean"),
    ("Neeman's Cotton Classic Everyday Sneakers", "fashion", "Neeman's", "Lightweight breathable organic cotton sneakers with cushioned recycled-rubber gum sole. Machine washable and versatile with denim, chinos, or ethnic casuals.", 2499, 2050, 30, "clean"),
    ("DailyObjects Forest Canvas Weekender Tote", "fashion", "DailyObjects", "Heavyweight 16oz water-resistant cotton canvas tote with vegetable-tanned leather straps, padded 16-inch laptop sleeve, and brass zip closure.", 2799, 2250, 18, "clean"),
    ("Souled Store Heavyweight Supima Cotton Overshirt", "fashion", "The Souled Store", "240 GSM combed cotton olive overshirt with twin chest pockets and relaxed drop-shoulder tailoring. Layers easily over tees from autumn to mild winter.", 1699, 1360, 27, "mixed"),
    ("Biba Block-Printed Mulmul Everyday Dupatta Set", "fashion", "Biba", "Soft Jaipur-inspired hand-block printed cotton kurta paired with airy mulmul dupatta and straight trousers in muted sage and ivory.", 3299, 2650, 15, "clean"),
    ("Campus North Plus Running Shoes", "fashion", "Campus", "Breathable knitted mesh trainers with responsive phylon midsole designed for morning campus runs and daily walking.", 1599, 1220, 36, "suspicious"),
    ("Rare Rabbit Textured Linen Blend Bandhgala Shirt", "fashion", "Rare Rabbit", "Tailored stone-beige linen-cotton blend shirt with concealed placket and breathable weave for interviews, presentations, and formal dinners.", 2599, 2100, 12, "mixed"),
    ("Wildcraft 32L Trailblazer Weatherproof Backpack", "fashion", "Wildcraft", "Ergonomic college and weekend backpack featuring padded back ventilation, rain cover, dedicated laptop bay, and twin bottle holsters.", 2199, 1780, 29, "clean"),
    ("Bombay Shirt Company Pure Linen Ivory Shirt", "fashion", "Bombay Shirt Co.", "Airy European-flax linen shirt tailored for humid Indian summers with mother-of-pearl buttons and soft unlined collar.", 3490, 2850, 21, "clean"),
    ("Comet X Lows Cream & Gum Lifestyle Sneakers", "fashion", "Comet", "Indian homegrown low-top streetwear sneakers built with supple vegan leather, plush ankle collar, and grippy natural gum outsole.", 4299, 3550, 22, "clean"),
    ("Andamen Classic Pima Cotton Forest Polo", "fashion", "Andamen", "Mercerized long-staple cotton pique polo in deep botanical green with structured collar that resists curling after washes.", 2690, 2180, 25, "clean"),
    ("Nicobar Chanderi Relaxed Tunic Kurta", "fashion", "Nicobar", "Understated handloom Chanderi cotton-silk tunic with clean side slits and breathable lining for festive evenings.", 4200, 3450, 16, "clean"),
    ("Snitch Relaxed Fit Ecru Cotton Cargo Chinos", "fashion", "Snitch", "Stretch-twill straight-leg cotton trousers with discreet flap pockets built for long studio days and weekend travel.", 1799, 1420, 34, "mixed"),
    ("Mokobara The Transit 30L Laptop Backpack", "fashion", "Mokobara", "Water-resistant nylon and vegan-leather commuter backpack with luggage trolley sleeve, 16-inch foam bay, and quick-access top pocket.", 4999, 4100, 19, "clean"),
    ("Raymond Park Avenue Wrinkle-Free Formal Trousers", "fashion", "Raymond", "Tailored charcoal-taupe formal pants in breathable poly-viscose blend designed for campus placements and corporate internships.", 2199, 1780, 31, "clean"),
    ("Jaypore Indigo Ajrakh Handblock Cotton Stole", "fashion", "Jaypore", "Artisanal Kutch Ajrakh natural-dyed organic cotton stole finished with hand-knotted tassels.", 1290, 1020, 28, "clean"),
    ("Woodland Camel Nubuck Outdoor Trail Boots", "fashion", "Woodland", "Rugged oil-treated nubuck leather ankle boots with high-traction lug sole built for Dehradun hill treks and winter rides.", 4495, 3690, 17, "clean"),
    ("Allen Solly Textured Cotton Crewneck Sweater", "fashion", "Allen Solly", "Mid-weight 100% combed cotton knit pullover in warm oatmeal—layerable over shirts without wool itch.", 2299, 1850, 26, "clean"),
    ("Bata Comfit Cushioned Leather Penny Loafers", "fashion", "Bata", "Slip-on espresso leather formal loafers featuring memory-foam footbed for all-day interview and office comfort.", 2499, 2020, 33, "clean"),
    ("Westside Studiofit Waffle Knit Lounge Hoodie", "fashion", "Westside", "Soft 300 GSM waffle-textured cotton-blend sage hoodie with minimalist tonal drawstrings and kangaroo pocket.", 1499, 1180, 40, "mixed"),
    ("Puma Smashic Matte Court Everyday Sneakers", "fashion", "Puma", "Clean minimalist court silhouette with SoftFoam+ step-in cushioning and durable rubber cupsole.", 2799, 2240, 29, "clean"),
    ("Manyavar Subtle Self-Weave Silk Blend Nehru Jacket", "fashion", "Manyavar", "Structured sand-gold textured waistcoat with welt chest pocket that elevates plain kurtas for weddings and convocations.", 2999, 2450, 20, "clean"),
    ("Mufti Washed Olive Utility Twill Overshirt", "fashion", "Mufti", "Garment-dyed cotton twill shacket with antique-brass snap buttons for effortless autumn layering.", 2399, 1920, 24, "clean"),
    ("Banjaaran Handcrafted Kolhapuri Leather Sandals", "fashion", "Banjaaran", "Modern cushioned-sole vegetable-tanned leather Kolhapuri chappals handmade by artisans with anti-slip rubber backing.", 2650, 2150, 18, "clean"),
    ("Marks & Spencer Pure Cotton Oxford Button-Down", "fashion", "Marks & Spencer", "Crisp breathable Oxford weave shirt in pale sky-ivory with neat chest pocket and easy-iron finish.", 2499, 2020, 27, "clean"),
    ("Wrogn Slim-Tapered Dark Indigo Stretch Jeans", "fashion", "Wrogn", "11.5oz cotton-elastane raw-wash denim with subtle fading and reinforced bar-tack pockets.", 1899, 1450, 35, "suspicious"),
    ("Gully Labs Baaz Suede Heritage Sneakers", "fashion", "Gully Labs", "Limited-batch Indian craft sneakers combining brushed suede overlays, hand-stitched heel accents, and cushioned EVA midsole.", 5490, 4550, 13, "clean"),
    ("Roadster Quilted Lightweight Packable Jacket", "fashion", "Roadster", "Windproof matte forest-green quilted puffer that packs into its own travel pouch for winter commutes.", 1999, 1540, 32, "mixed"),
    ("Fabindia Woven Organic Cotton Kurta Pyjama Set", "fashion", "Fabindia", "Matched natural-dyed ecru kurta and drawstring cotton pyjama crafted for relaxed festive wear.", 2790, 2280, 22, "clean"),
    ("Skechers Go Walk Flex Breathable Slip-On Shoes", "fashion", "Skechers", "Ultra-lightweight slip-on walking trainers with Air-Cooled Goga Mat insole ideal for long campus days.", 4499, 3690, 21, "clean"),

    # =========================================================================
    # HOME (30)
    # =========================================================================
    ("Ellementry Stoneware Matte Pour-Over Kettle", "home", "Ellementry", "Artisanal food-safe matte ceramic kettle with walnut-finish ergonomic handle and precision gooseneck spout for filter coffee and Darjeeling tea.", 2490, 2050, 14, "clean"),
    ("Homesake Brushed Antique Brass Table Lamp", "home", "Homesake", "Warm linen-shade bedside and study lamp mounted on a weighted brushed brass pedestal. Compatible with standard B22/E27 warm LED bulbs.", 2899, 2320, 21, "clean"),
    ("Chumbak Handwoven Oatmeal Cotton Cushion Set (2 pcs)", "home", "Chumbak", "Textured slub-weave 16x16 inch cotton cushion covers with concealed brass zippers and plush microfiber fillers for living rooms and reading nooks.", 1299, 1020, 33, "clean"),
    ("Milton Thermosteel Carafe Vacuum Flask 1.5L", "home", "Milton", "Double-walled 304 stainless steel thermal carafe keeping masala chai piping hot for 18 hours or chilled water cold for 24 hours.", 1649, 1340, 38, "clean"),
    ("Wakefit Orthopedic Memory Foam Pillow", "home", "Wakefit", "Ergonomic cervical-support memory foam pillow wrapped in a breathable removable bamboo-blend cover for restorative sleep.", 1499, 1190, 44, "mixed"),
    ("Agaro Regency Espresso & Cappuccino Maker", "home", "Agaro", "15-bar compact home coffee machine with stainless steel steam frothing wand and detachable 1.2L water tank.", 7999, 6650, 6, "mixed"),
    ("Solimo Microfiber Anti-Skid Cotton Dhurrie Rug", "home", "Solimo", "4x6 feet hand-tufted neutral jute-and-cotton woven floor rug that adds warmth to tiled Indian apartments without shedding.", 1799, 1380, 17, "suspicious"),
    ("Borosil Larah Opalware Minimalist Dinner Set (19 pcs)", "home", "Borosil", "Lightweight chip-resistant ivory opal glass dinnerware set safe for microwave and daily dishwasher cycles.", 2399, 1960, 20, "clean"),
    ("Atomberg Renesa 1200mm BLDC Ceiling Fan", "home", "Atomberg", "Energy-saving 28W brushless DC ceiling fan with smart remote, boost mode, and inverter-stabilized silent airflow.", 3699, 3050, 23, "clean"),
    ("Sleepyhead Reversible Cotton Double Dohar Quilt", "home", "Sleepyhead", "3-layer breathable 100% cotton flannel-filled AC summer blanket in muted sage and warm sandstone.", 2199, 1780, 29, "clean"),
    ("Fabindia Handloom Cotton Ivory Window Curtains (Set of 2)", "home", "Fabindia Home", "7-foot textured slub-cotton light-filtering curtains with concealed back tabs for calm, sunlit Indian living spaces.", 2490, 2020, 24, "clean"),
    ("Good Earth Hand-Thrown Ceramic Table Planter", "home", "Good Earth", "Satin-glazed stoneware indoor planter with drainage saucer tailored for pothos, snake plants, or peace lilies.", 1650, 1340, 22, "clean"),
    ("Hawkins Futura Hard-Anodised Tea & Milk Saucepan 1.5L", "home", "Hawkins", "Heavy-gauge 4.06mm hard-anodised induction-ready pan with stay-cool handle and drip-free pouring rim.", 1195, 970, 46, "clean"),
    ("Wonderchef Regenta French Press Coffee Maker 600ml", "home", "Wonderchef", "Borosilicate glass plunger carafe with dual stainless mesh filter for rich Estate Arabica brew in 4 minutes.", 1299, 1020, 35, "clean"),
    ("Nestasia Ribbed Glass Water Carafe & Tumbler Set", "home", "Nestasia", "Bedside fluted borosilicate pitcher with nested drinking glass lid in warm smoked amber tint.", 1149, 910, 31, "clean"),
    ("Trident 550 GSM Combed Cotton Bath Towel Set (2 pcs)", "home", "Trident", "Plush zero-twist hotel-weight cotton towels in warm sand and deep forest green with fast-dry loops.", 1099, 860, 48, "clean"),
    ("Philips Hue-Style Wiz Smart Warm-to-Cool LED Floor Lamp", "home", "Philips", "Slim matte-black vertical ambient corner lamp with tunable 2700K–6500K presets via Wi-Fi app.", 4299, 3520, 16, "clean"),
    ("Urban Ladder Solid Sheesham Wood Bedside Side Table", "home", "Urban Ladder", "Compact hand-finished Indian rosewood nightstand with smooth single drawer and lower book shelf.", 6499, 5400, 10, "clean"),
    ("Spaces Organic 300-TC King Cotton Bedsheet Set", "home", "Spaces", "Sateen-finish breathable long-staple cotton double bedsheet with two envelope pillow covers in warm alabaster.", 2299, 1860, 28, "clean"),
    ("Nicobar Brass & Mango Wood Serving Platter", "home", "Nicobar Home", "Hand-turned seasoned mango wood cheese and chai snack board inlaid with brushed antique brass handles.", 1950, 1580, 19, "clean"),
    ("Havells Capture 750W 2-Slice Pop-Up Toaster", "home", "Havells", "Matte cool-touch stainless breakfast toaster with 7 browning controls, cancel button, and slide-out crumb tray.", 1899, 1520, 34, "mixed"),
    ("Clay Craft Matte Ivory Stoneware Pasta & Curry Bowls (4 pcs)", "home", "Clay Craft", "Wide-rim kiln-fired stoneware serving bowls safe for oven, microwave, and everyday Indian dal-rice meals.", 1399, 1120, 30, "clean"),
    ("Pigeon by Stovekraft Amaze Induction Cooktop 1800W", "home", "Pigeon", "Feather-touch ceramic-glass induction stove with 7 Indian cooking presets and automatic voltage cut-off.", 1999, 1590, 27, "mixed"),
    ("Pure Home + Living Minimalist Silent Wall Clock", "home", "Pure Home + Living", "12-inch sweep-movement silent analog clock framed in warm oak veneer with brushed brass hands.", 1899, 1520, 25, "clean"),
    ("Freedom Tree Hand-Tufted Geometric Cotton Cushion Cover", "home", "Freedom Tree", "Textured loom-woven botanical cushion cover crafted in heavy organic cotton duck.", 1190, 940, 32, "clean"),
    ("Prestige Svachh 3L Stainless Steel Pressure Cooker", "home", "Prestige", "Deep-lid spillage-control stainless cooker with alpha induction base built for daily Indian kitchen durability.", 2495, 2040, 37, "clean"),
    ("Borosil Vision Classic Glass Mixing Bowls (Set of 3)", "home", "Borosil", "Thermal-shock-resistant 100% borosilicate glass bowls that go straight from freezer to microwave.", 995, 790, 42, "clean"),
    ("Cello Checkers Airtight Kitchen Storage Jar Set (12 pcs)", "home", "Cello", "BPA-free stackable modular pantry containers for dals, poha, spices, and dry fruits.", 1099, 840, 40, "suspicious"),
    ("Servewell Natural Bamboo Folding Breakfast Lap Tray", "home", "Servewell", "Eco-friendly smooth bamboo serving and laptop bed tray with sturdy foldable legs and raised spill edge.", 1299, 1020, 26, "clean"),
    ("Homesake Warm Linen Nordic Pendant Ceiling Light", "home", "Homesake", "Handcrafted pleated ivory fabric hanging shade with antique brass canopy for dining corners.", 2199, 1760, 18, "clean"),

    # =========================================================================
    # HOSTEL ESSENTIALS (30)
    # =========================================================================
    ("Prestige PKOSS 1.5L Stainless Electric Kettle", "hostel essentials", "Prestige", "Hostel staple 1500W fast-boil stainless steel kettle with auto cut-off, cool-touch handle, and 360-degree swivel base for instant noodles, tea, and hot water.", 899, 720, 62, "clean"),
    ("Wipro Garnet 9W Folding LED Study Lamp", "hostel essentials", "Wipro", "Flicker-free eye-care desk lamp with 3 color temperatures (warm, neutral, cool daylight), touch dimmer, and foldable matte ivory stem.", 1199, 960, 48, "clean"),
    ("Cello Puro Matte Forest Insulated Bottle 1L", "hostel essentials", "Cello", "Leak-proof vacuum insulated 1-litre steel flask with powder-coated matte finish that fits standard backpack side pockets.", 799, 640, 55, "clean"),
    ("GM Modular 4-Socket Spike Guard Extension Board", "hostel essentials", "GM Modular", "Heavy-duty 2-metre extension strip with individual master switches, surge protection, and universal Indian sockets for laptop, lamp, and phone adapters.", 649, 510, 70, "clean"),
    ("Portronics My Buddy K Foldable Aluminum Laptop Stand", "hostel essentials", "Portronics", "6-level height-adjustable anodized aluminum laptop riser that improves posture and airflow during long coding marathons.", 749, 590, 41, "mixed"),
    ("Kuber Beechwood Multi-Slot Desk Organizer", "hostel essentials", "Kuber Craft", "Solid natural wood caddy for pens, notebooks, sticky notes, and charging cables—keeps compact hostel study desks clutter-free.", 599, 460, 35, "clean"),
    ("Bajaj Majesty DX-6 1000W Dry Iron", "hostel essentials", "Bajaj", "Lightweight non-stick coated dry iron with thermal fuse safety and 360-degree swivel cord for crisp placement-interview shirts.", 799, 640, 39, "mixed"),
    ("SleepyCat Breathable Cotton Single Bedsheet Set", "hostel essentials", "SleepyCat", "300-thread-count combed cotton single-bed sheet in warm stone beige with matching pillow cover—pre-washed for softness.", 999, 780, 26, "suspicious"),
    ("Milton Executive 3-Container Insulated Steel Tiffin", "hostel essentials", "Milton", "Leak-proof stainless steel lunch box with soft washable jacket—keeps mess/canteen meals hot for 5 hours.", 699, 550, 54, "clean"),
    ("Havells Immersion Water Heater Rod 1500W", "hostel essentials", "Havells", "Nickel-plated anti-corrosion heating rod with bucket hook and touch-protection cover for chilly North Indian hostel winters.", 749, 590, 49, "clean"),
    ("Wakefit Single-Bed Foldable Memory Foam Mattress Topper", "hostel essentials", "Wakefit", "2-inch high-resilience foam topper with washable zipper cover that transforms hard wooden hostel cots instantly.", 2699, 2190, 18, "clean"),
    ("Godrej Nav-Tal 6-Lever Brass Padlock (65mm)", "hostel essentials", "Godrej", "Heavy-duty riveted steel and brass hostel cupboard and room door padlock supplied with 3 precision keys.", 499, 390, 65, "clean"),
    ("Philips Rechargeable Emergency LED Study Lantern", "hostel essentials", "Philips", "Bright 6-hour backup portable LED lantern with USB recharge for unexpected hostel power cuts during exam week.", 899, 720, 44, "clean"),
    ("Borosil Hydra Trek Stainless Insulated Tumbler 500ml", "hostel essentials", "Borosil", "Double-wall copper-lined travel coffee mug with flip lid that fits library desks and lecture hall armrests.", 895, 720, 46, "clean"),
    ("Pigeon 1.2L Multi-Purpose Electric Egg & Maggi Kettle", "hostel essentials", "Pigeon", "Wide-mouth 600W low-wattage hostel multipurpose cooker with glass lid for boiling eggs, soups, and midnight noodles.", 1249, 980, 38, "mixed"),
    ("Solimo Foldable Canvas Laundry Hamper Basket", "hostel essentials", "Solimo", "Waterproof PE-lined 45L collapsible cotton-linen laundry bin with sturdy side handles that tucks neatly under beds.", 549, 420, 52, "clean"),
    ("Usha Mist Air Icy 200mm Compact Desk Fan", "hostel essentials", "Usha", "Whisper-quiet personal table fan with 100% copper motor and thermal overload protection for humid hostel study desks.", 1499, 1210, 27, "clean"),
    ("Signoraware Borosilicate Microwave Safe Mug & Bowl Set", "hostel essentials", "Signoraware", "Two-piece spill-lock glass snack bowl and mug ideal for warming milk, oats, and canteen leftovers safely.", 599, 470, 50, "clean"),
    ("Syska 6-Outlet Surge Protector Power Strip (3m)", "hostel essentials", "Syska", "Long 3-metre heavy copper cord extension board with overload circuit breaker and dual USB-A charging ports.", 999, 790, 42, "clean"),
    ("Deco Pride Non-Slip Velvet Clothes Hangers (Set of 12)", "hostel essentials", "Deco Pride", "Ultra-slim flocked space-saving cupboard hangers with 360-degree chrome hooks that double hostel almirah capacity.", 549, 420, 60, "clean"),
    ("Lifelong 600W Compact Sandwich & Toast Maker", "hostel essentials", "Lifelong", "Non-stick grill plates with cool-touch latch and power indicator LED for quick 3-minute hostel breakfasts.", 1099, 860, 31, "mixed"),
    ("Nayasa Under-Bed Zippered Storage Organizer Bag (Set of 2)", "hostel essentials", "Nayasa", "Breathable non-woven fabric storage totes with clear viewing window for storing winter woollens and spare linen.", 599, 450, 47, "clean"),
    ("Ambrane 45W Type-C Laptop & Phone PD Wall Charger", "hostel essentials", "Ambrane", "Single travel-friendly Indian plug charger powering both ultrabook and smartphone to cut hostel desk clutter.", 1299, 1020, 36, "clean"),
    ("Scotch-Brite Microfiber Desk & Screen Cleaning Kit", "hostel essentials", "Scotch-Brite", "Lint-free reusable microfiber cloths with safe anti-static mist for laptops, monitors, spectacles, and study tables.", 399, 310, 75, "clean"),
    ("Crompton InstaBliss 1200W Mini Room Quartz Heater", "hostel essentials", "Crompton", "Compact twin-rod winter heater with tip-over safety switch ideal for Dehradun and hill-campus December nights.", 1499, 1210, 23, "clean"),
    ("Tukzer Foldable Lap Desk Bed Study Table", "hostel essentials", "Tukzer", "Sturdy matte-woodgrain portable bed desk with tablet groove, cup slot, and anti-skid foldable steel legs.", 849, 650, 33, "suspicious"),
    ("SleepyCat Soft Microfiber Single Comforter Blanket", "hostel essentials", "SleepyCat", "All-season 200 GSM breathable single-bed duvet stitched in box-baffle pattern so filling never clumps after laundry.", 1599, 1290, 29, "clean"),
    ("Orient Electric Rechargeable Clip-On Reading Light", "hostel essentials", "Orient", "Warm-white flexible gooseneck clip lamp that attaches to hostel bed frames without disturbing sleeping roommates.", 549, 430, 51, "clean"),
    ("Zebronics Zeb-NC3300 Silent Laptop Cooling Pad", "hostel essentials", "Zebronics", "Dual 120mm quiet fans with perforated metal mesh and retractable stand to keep laptops cool during heavy builds.", 799, 610, 37, "mixed"),
    ("Faber 400ml Personal USB Rechargeable Blender Bottle", "hostel essentials", "Faber", "6-blade stainless portable shake blender for quick post-gym protein shakes, cold coffee, and banana smoothies.", 1399, 1090, 25, "clean"),

    # =========================================================================
    # GIFTS (30)
    # =========================================================================
    ("Vahdam India Imperial Masala Chai & Tea Gift Box", "gifts", "Vahdam", "Curated linen-textured presentation box containing 4 loose-leaf Indian teas (Assam Masala Chai, Darjeeling First Flush, Earl Grey, Tulsi Green) with brass infuser.", 1499, 1220, 32, "clean"),
    ("Kama Ayurveda Botanical Grooming Mini Ritual Box", "gifts", "Kama Ayurveda", "Travel-friendly wellness gift box featuring pure Kannauj rose water mist, vetiver soap, and almond skin oil in minimalist glass bottles.", 1850, 1520, 19, "clean"),
    ("Odd Giraffe Linen Hardcover Undated Productivity Planner", "gifts", "Odd Giraffe", "120 GSM fountain-pen-friendly cream paper planner bound in woven forest-green linen with monthly goals, habit logs, and ribbon bookmark.", 1299, 1020, 28, "clean"),
    ("Clay Craft Hand-Glazed Speckled Ceramic Mug Pair", "gifts", "Clay Craft", "Set of two 320ml studio-pottery stoneware coffee tumblers with tactile raw clay base and satin sage-ivory glaze, packed in a gift-ready craft box.", 949, 750, 37, "clean"),
    ("Phool Natural Sandalwood & Cedarwood Soy Candle Duo", "gifts", "Phool", "Hand-poured biodegradable soy wax candles infused with Mysore sandalwood and Himalayan cedarwood oils, 45-hour clean burn time each.", 1199, 940, 25, "mixed"),
    ("Lapis Bard Brass & Matte Black Rollerball Pen", "gifts", "Lapis Bard", "Weighted precision-balanced writing instrument presented in a suede-lined gift case—ideal for graduation and faculty gifting.", 2299, 1880, 14, "clean"),
    ("Blue Tokai Artisanal Pour-Over Coffee Starter Kit", "gifts", "Blue Tokai", "Includes Chikmagalur medium-roast freshly ground Arabica coffee, ceramic V60 dripper, and 40 unbleached paper filters.", 1599, 1290, 22, "clean"),
    ("Tied Ribbons Brass Diya & Incense Festive Hamper", "gifts", "Tied Ribbons", "Traditional hammered-brass tea-light holders with hand-rolled temple-flower incense cones packaged for Diwali and housewarming gifts.", 899, 670, 40, "suspicious"),
    ("Forest Essentials Kashmiri Saffron & Rose Bath Trio", "gifts", "Forest Essentials", "Luxury Ayurvedic gift coffret containing pure saffron body mist, cold-pressed silk soap, and softening bath oil.", 2450, 2020, 17, "clean"),
    ("Subko Specialty Indian Single-Estate Coffee Gift Tin", "gifts", "Subko Coffee", "Small-batch roasted Ratnagiri Estate whole beans paired with tasting notes booklet in a keepsake embossed tin.", 1150, 920, 29, "clean"),
    ("Paul & Mike Farm-to-Bar Indian Craft Chocolate Assortment", "gifts", "Paul & Mike", "Box of 6 award-winning fine cacao bars infused with Alphonso mango, Sitaphal, Malabar pepper, and roasted almonds.", 1350, 1090, 34, "clean"),
    ("Anandini Himalaya Tea Kangra Blooming Tea Chest", "gifts", "Anandini Tea", "Dharamshala artisanal whole-leaf botanical infusions with chamomile, rhododendron, and spiced Himalayan ginger.", 1690, 1380, 21, "clean"),
    ("Kimirica The Gulistan Rose & Oud Luxury Gift Box", "gifts", "Kimirica", "100% vegan paraben-free shower gel, body lotion, hand cream, and bath salt curated in an ivory keepsake box.", 1599, 1280, 26, "clean"),
    ("Smoor Artisanal Belgian & Indian Spice Truffle Box (16 pcs)", "gifts", "Smoor", "Hand-crafted couverture chocolate truffles featuring cardamom praline, filter coffee ganache, and hazelnut crisp.", 1299, 1040, 31, "clean"),
    ("Teabox Darjeeling First Flush Luxury Sampler Set", "gifts", "Teabox", "Vacuum-sealed single-estate Darjeeling spring teas with precision steel measuring spoon in a minimal matte gift box.", 1799, 1450, 23, "clean"),
    ("Mason & Co Organic Dark Chocolate Tasting Hamper", "gifts", "Mason & Co", "Auroville bean-to-bar organic 70% dark chocolate collection crafted with South Indian cacao and unrefined cane sugar.", 1099, 880, 30, "clean"),
    ("Ellementry Handcrafted Brass & Mango Wood Coaster Set", "gifts", "Ellementry", "Set of 4 minimalist square wooden tea coasters with antique brass inlay and matching countertop caddy.", 1190, 950, 28, "clean"),
    ("Chumbak Brass Urli Bowl & Floating Candle Gift Set", "gifts", "Chumbak", "Hammered traditional brass water bowl paired with rose-petal potpourri and 4 beeswax floating diyas.", 1499, 1190, 24, "clean"),
    ("Bombay Shaving Company Charcoal Grooming Gift Kit", "gifts", "Bombay Shaving Co.", "Complete self-care gift pack with bamboo-charcoal face wash, scrub, sheet mask, and travel dopp pouch.", 1099, 860, 35, "mixed"),
    ("Doodle Collection Handmade Cotton-Rag Leather Journal", "gifts", "Doodle", "Deckle-edged 160-page unruled art and writing journal bound in supple tan cover with antique brass clasp.", 849, 670, 39, "clean"),
    ("Good Earth Hand-Poured Lemongrass & Vetiver Jar Candle", "gifts", "Good Earth", "Crisp monsoon-inspired natural soy-beeswax blend candle housed in a reusable fluted porcelain vessel.", 1650, 1340, 20, "clean"),
    ("Conscious Food Himalayan Multiflora Honey & Spice Hamper", "gifts", "Conscious Food", "Raw forest honey, Lakadong turmeric, and whole Malabar black pepper packed in rustic reusable glass jars.", 1249, 990, 27, "clean"),
    ("ITC Fabelle Exquisite Ganache Celebration Box", "gifts", "Fabelle", "Rich single-origin dark and milk chocolate ganache cubes presented in an embossed gold-accented gift sleeve.", 1195, 960, 33, "clean"),
    ("Nestasia Matte Ceramic Tea-For-One Pot & Cup Set", "gifts", "Nestasia", "Stackable stoneware personal teapot resting neatly atop its matching tea cup in warm cream speckle glaze.", 1349, 1080, 25, "clean"),
    ("Fabindia Organic Cotton Hand-Embroidered Cushion Gift Pair", "gifts", "Fabindia", "Two subtle tonal-embroidered cotton-linen cushion covers wrapped with a reusable woven cotton ribbon.", 1590, 1290, 22, "clean"),
    ("Phool Pure Kannauj Rose & Jasmine Reed Diffuser", "gifts", "Phool", "Alcohol-free essential oil room diffuser with natural rattan reeds delivering 60 days of gentle floral calm.", 999, 790, 36, "clean"),
    ("Svasti Brass Ganesha & Sandalwood Incense Keepsake Box", "gifts", "Svasti", "Compact antique-finish solid brass desk idol accompanied by pure Mysore sandalwood dhoop sticks.", 1399, 1080, 21, "mixed"),
    ("Minimalist Daily Radiance Skincare Discovery Kit", "gifts", "Minimalist", "Science-backed travel gift kit featuring cleanser, niacinamide serum, and broad-spectrum SPF 50 sunscreen.", 1199, 960, 34, "clean"),
    ("Nicobar Brass Bookmark & Linen Notebook Desk Duo", "gifts", "Nicobar", "Etched antique brass page marker paired with a lay-flat dotted notebook for writers and architects.", 1250, 1010, 28, "clean"),
    ("Paper Boat Artisanal Dry Fruit & Chikki Festive Box", "gifts", "Paper Boat", "Nostalgic Indian festive assortment featuring Kashmiri almonds, roasted pistachios, and sesame-jaggery brittle.", 899, 690, 41, "suspicious"),

    # =========================================================================
    # ACCESSORIES (30)
    # =========================================================================
    ("Nappa Dori Vegetable-Tanned Leather Bifold Wallet", "accessories", "Nappa Dori", "Hand-stitched full-grain tan leather wallet with 6 RFID-shielded card slots, twin currency sleeves, and natural patina that deepens with use.", 2199, 1790, 23, "clean"),
    ("Titan Minimalist Antique Gold Dial Analog Watch", "accessories", "Titan", "Ultra-slim 40mm champagne-ivory dial watch framed in brushed antique gold with a supple forest-green leather strap and 3ATM water resistance.", 3695, 3050, 18, "clean"),
    ("Lenskart Vincent Chase Polarized Tortoise Sunglasses", "accessories", "Vincent Chase", "UV400 polarized matte tortoise-shell acetate frames with lightweight spring hinges built for harsh Indian afternoon glare.", 1499, 1180, 31, "mixed"),
    ("Bellroy-Style Slim Tech Pouch Cable Organizer", "accessories", "DailyObjects", "Structured water-repellent canvas pouch with elastic loops for SSDs, GaN chargers, earbuds, and USB-C dongles.", 1149, 910, 40, "clean"),
    ("Hidesign Full-Grain Brass Buckle Belt", "accessories", "Hidesign", "Vegetable-tanned espresso brown formal leather belt paired with a solid brushed-brass buckle—fits formal trousers and chinos cleanly.", 1695, 1380, 26, "clean"),
    ("Spigen Rugged Armor Matte Laptop Sleeve 14-inch", "accessories", "Spigen", "Shock-absorbing microfiber-lined protective laptop sleeve with hidden magnetic accessory pocket for slim ultrabooks and MacBooks.", 1899, 1520, 29, "clean"),
    ("Fastrack Minimal Silicone Strap Everyday Watch", "accessories", "Fastrack", "Clean matte dial analog timepiece with sweat-proof silicone strap for college lectures and weekend travel.", 1395, 1060, 24, "suspicious"),
    ("Mokobara Embroidered Passport & Boarding Wallet", "accessories", "Mokobara", "Vegan-leather travel document organizer holding passport, boarding passes, SIM ejector pin, and 4 international cards.", 1299, 1020, 20, "mixed"),
    ("Casio Vintage A168WA Stainless Digital Watch", "accessories", "Casio", "Iconic retro brushed-steel digital timepiece with electro-luminescent backlight, stopwatch, and 7-year battery life.", 2695, 2240, 27, "clean"),
    ("John Jacobs Zero-Power Blue-Cut Computer Glasses", "accessories", "John Jacobs", "Featherlight Italian-acetate round frames with anti-glare blue-light filtering lenses for long coding and study hours.", 2499, 2020, 22, "clean"),
    ("Timex Weekender Cream Dial Olive Nylon Watch", "accessories", "Timex", "Classic 38mm Indiglo backlit field watch paired with an interchangeable slip-through forest-olive fabric strap.", 3195, 2620, 21, "clean"),
    ("Da Milano Textured Pebble Leather Card Holder", "accessories", "Da Milano", "Ultra-slim Italian-leather front-pocket card case with 4 quick-slide slots and central folded-note compartment.", 1599, 1290, 25, "clean"),
    ("Kompanero Hand-Woven Distressed Leather Sling Bag", "accessories", "Kompanero", "Compact artisan-finished crossbody everyday bag with antique brass zippers and soft cotton lining.", 3490, 2850, 15, "clean"),
    ("Zouk Handcrafted Ikat Vegan-Leather Laptop Sleeve 15.6\"", "accessories", "Zouk", "PETA-approved Indian Ikat woven fabric laptop sleeve with plush quilted interior and water-resistant base.", 1499, 1190, 32, "clean"),
    ("Fossil Minimalist Espresso Leather Chronograph Watch", "accessories", "Fossil", "42mm satin-ivory dial chronograph encased in brushed steel with quick-release stitched brown leather strap.", 6995, 5850, 11, "clean"),
    ("Ray-Ban Classic Matte Havana Wayfarer Sunglasses", "accessories", "Ray-Ban", "Timeless UV-protective crystal-green G-15 glass lenses in durable hand-polished acetate frames.", 7490, 6290, 12, "clean"),
    ("WildHorn RFID-Protected Top-Grain Leather Wallet", "accessories", "WildHorn", "Spacious Indian-currency-sized bifold wallet featuring coin pouch, ID window, and gift tin packaging.", 899, 690, 44, "mixed"),
    ("DailyObjects Magnetic MagSafe Leather Card Wallet", "accessories", "DailyObjects", "Snap-on vegan-leather 3-card phone wallet with strong N52 magnets and precision thumb cutout.", 999, 790, 38, "clean"),
    ("Eske Paris Structured Tan Leather Key & Coin Fob", "accessories", "Eske", "Brushed brass carabiner clip paired with hand-burnished saddle leather strap for hostel keys and AirTag.", 799, 640, 35, "clean"),
    ("Native Union Stow Slim AirPods & Cable Case", "accessories", "Native Union", "Textured canvas and matte-coated protective carry case with water-repellent zipper for wireless earbuds.", 1499, 1210, 24, "clean"),
    ("Urban Forest Matte Espresso Reversible Leather Belt", "accessories", "Urban Forest", "Twist-buckle dual-tone formal belt switching effortlessly between dark brown and matte black sides.", 949, 730, 42, "suspicious"),
    ("Tiger Marron Minimalist Leather Valet Desk Tray", "accessories", "Tiger Marron", "Snap-corner full-grain leather catchall tray for keeping watch, spectacles, rings, and keys organized overnight.", 1590, 1290, 20, "clean"),
    ("Hidesign Leather-Trimmed Travel Dopp Kit Pouch", "accessories", "Hidesign", "Waterproof-lined cotton canvas toiletry organizer with genuine tan leather gussets and solid brass zip.", 2295, 1880, 19, "clean"),
    ("Modern Myth Sculpted Matte Claw & Minimal Hair Clip Set", "accessories", "Modern Myth", "Cellulose-acetate tortoiseshell hair accessories engineered for secure grip without creasing.", 799, 630, 36, "clean"),
    ("Lavie Structured Sage Everyday Crossbody Clutch", "accessories", "Lavie", "Clean minimalist flap sling with detachable strap, inner zip divider, and subtle brushed-gold clasp.", 1699, 1360, 28, "mixed"),
    ("Postfold Merinos-Soft Woven Neutral Travel Scarf", "accessories", "Postfold", "Lightweight breathable modal-cotton scarf in warm stone grey—ideal for chilly AC trains and evening commutes.", 1099, 880, 30, "clean"),
    ("Rashki Banana-Leather Slim MacBook Folio 13-inch", "accessories", "Rashki", "Sustainable Indian plant-based leather sleeve with magnetic flap closure and soft micro-suede lining.", 1999, 1620, 22, "clean"),
    ("Titan Raga Minimal Champagne Mesh Strap Watch", "accessories", "Titan", "Delicate 30mm sunray dial watch paired with an adjustable antique-gold stainless steel Milanese mesh band.", 4295, 3550, 17, "clean"),
    ("Vincent Chase Polarized Matte Black Aviator Sunglasses", "accessories", "Vincent Chase", "Ultra-light stainless steel aviator frames with glare-blocking polarized lenses and soft silicone nose pads.", 1399, 1090, 34, "clean"),
    ("Bellroy Lite Lightweight Ripstop Sling Mini", "accessories", "Bellroy", "Featherweight 4L recycled-ripstop everyday sling with magnetic clasp strap, sunglass pocket, and integrated key clip.", 4490, 3690, 16, "clean"),
]

GENUINE_USER_NAMES = [
    "Aarav Sharma", "Diya Nair", "Rohan Kulkarni", "Ananya Verma", "Kabir Mehta",
    "Ishita Bose", "Siddharth Rao", "Meera Iyer", "Aditya Joshi", "Priya Menon",
    "Vikramaditya Singh", "Neha Deshmukh", "Arjun Malhotra", "Kavya Reddy", "Pranav Gupta",
    "Shruti Saxena", "Rishabh Tiwari", "Tanvi Chatterjee", "Devansh Patel", "Sneha Pillai",
    "Harshvardhan Rawat", "Pooja Negi", "Manish Bisht", "Ritika Chauhan", "Nikhil Bansal",
    "Swati Agarwal", "Gaurav Pandey", "Akanksha Mishra", "Varun Kapoor", "Simran Kaur",
    "Karan Thakur", "Nandini Bhatt",
]

FAKE_FARM_USER_NAMES = [
    "User9941", "Shopper_Fast", "DealKing2026", "RajuBuyer01", "BestReview99",
    "QuickCart_X", "Buyer8821", "PromoUser07", "StarFive_IN", "ClickShop44",
    "VerifiedBot12", "SuperDeals88",
]

GENUINE_TEMPLATES_BY_CATEGORY = {
    "electronics": [
        (5, "Used this daily for two months during my semester labs in Dehradun. Battery backup is genuinely close to the advertised hours, build feels solid, and USB-C charging is super convenient. Only minor gripe is the cable could be slightly longer."),
        (4, "Clean matte finish and very dependable performance for the price in INR. Sound/response is crisp without any weird distortion. Packaging was neat and delivery took 3 days. Worth buying if you want no-nonsense reliability."),
        (4, "Really impressed with how sturdy this feels compared to cheaper marketplace clones. Works seamlessly with my Linux laptop and Android phone. Slightly heavier than expected, so keep that in mind if you commute light."),
        (3, "Decent everyday electronics product. Core functionality works reliably and battery holds up well, though the companion features feel basic and it gets slightly warm during fast charging. Fair value if you catch a good price."),
        (5, "Bought after comparing three models. Zero connectivity drops over 6 weeks of hostel Wi-Fi congestion, tactile controls feel thoughtful, and no cheap glossy plastic anywhere."),
        (2, "Build quality is acceptable, but latency was noticeable during video calls and customer support took four days to respond. Works fine for casual playback, just not ideal for heavy gamers or pro editing."),
    ],
    "fashion": [
        (5, "Fabric breathes effortlessly in humid weather and the stitching around the collar and seams is clean with zero loose threads. True to Indian sizing—I ordered M and it drapes neatly without shrinking after two gentle washes."),
        (4, "Looks understated and far more refined than loud fast-fashion pieces. Very comfortable for 8-hour college days. Colour is marginally warmer in daylight than in studio shots, which I actually prefer."),
        (4, "Great everyday utility and durable canvas/fabric weight. Holds its shape well even when packed for a weekend trip home. Dry-cleaning or gentle cold wash is recommended to preserve texture."),
        (3, "Good design and soft material, though the fit runs slightly snug across the shoulders. If you prefer a relaxed silhouette, size up one notch. Finish is neat overall."),
        (5, "Wore this to our university project presentation and got multiple compliments. Natural texture feels premium against the skin and does not crease easily."),
        (2, "The color and minimal styling are lovely, but the sole/fabric needed a full week to break in and felt stiff initially. Better suited for occasional wear than long walks."),
    ],
    "home": [
        (5, "Brings a calm, hotel-like warmth to our apartment living room. Material finish is genuinely solid—no uneven glaze or wobbly base. Easy to wipe clean and looks timeless next to wood furniture."),
        (4, "Very thoughtfully proportioned for compact Indian flats. Works smoothly out of the box and feels built to last years rather than months. Slightly pricier than mass-market plastics, yet worth the tactile upgrade."),
        (4, "Heat retention and everyday ergonomics are spot on. Used every morning for filter coffee and masala chai with zero dripping. Just avoid abrasive scrubbers to protect the matte finish."),
        (3, "Looks gorgeous on the side table, though assembly/care takes a little patience and it is heavier than expected. Great aesthetic upgrade if you want minimal clutter."),
        (5, "Packaging had zero plastic filler breakage and the craftsmanship looks authentic. We ordered a second piece for the study room within a week."),
        (2, "Aesthetically pleasing, however capacity is smaller than I imagined for a family of four. Ideal for 1–2 people, not large gatherings."),
    ],
    "hostel essentials": [
        (5, "Absolute lifesaver during exam week in hostel! Heats quickly, switches off automatically without tripping the room MCB, and cleans out in thirty seconds. Cord length is a bit short so pair it with an extension board."),
        (4, "Compact footprint fits neatly on a cramped hostel study table. Solid build quality with zero wobbling or cheap rattle. Been using it every single night for four months without a single hiccup."),
        (4, "Very practical student buy. Doesn't take much bag space when shifting rooms between semesters, and power draw is safe for standard 6A hostel sockets. Wish it came with a small carry pouch."),
        (3, "Does the job reliably for day-to-day college use. Finish scratches slightly if tossed in a backpack with keys, and instructions are minimal, but functionally dependable for the budget."),
        (5, "Bought this in my 3rd year and still going strong in final year. Saves tons of canteen money and works reliably even during Dehradun winter mornings."),
        (2, "Works okay for light use, but the switch feels slightly stiff and it takes longer than advertised when filled to max capacity. Fine for solo use, too slow for sharing with roommates."),
    ],
    "gifts": [
        (5, "Gifted this to my elder sister for her housewarming and the presentation looked boutique-grade right out of the box—didn't even need extra wrapping paper. Quality of the contents matched the thoughtful packaging."),
        (4, "Lovely, understated Indian craft gift that doesn't feel generic or overly flashy. Arrived intact with fresh aroma/finish. Delivery box had a minor dent on one corner, though the inner gift box was spotless."),
        (4, "My faculty mentor genuinely appreciated this. Tasteful muted tones, neat detailing, and practical enough to be used every day rather than sitting on a shelf."),
        (3, "Nice aesthetic and pleasant fragrance/craftsmanship, though portion size is slightly modest for the INR price. Best suited as a refined personal gift rather than a large family hamper."),
        (5, "Ordered two sets for Diwali gifting—zero broken ceramic or leaked seals, and everyone asked where we found such minimal packaging."),
        (2, "Presentation is clean, but shipping took 6 days and the outer sleeve looked slightly scuffed. Contents inside are decent, just order well ahead of your event date."),
    ],
    "accessories": [
        (5, "Minimalist design with genuine craft feel. Stitching is tight, hardware has a nice subtle weight, and it slides smoothly into jeans or formal trouser pockets without creating a bulky lump."),
        (4, "Using this daily for office and campus commute for 3 months now. Finish is ageing gracefully with light patina and zippers/clasps remain smooth. Slightly snug when completely stuffed with cards."),
        (4, "Clean everyday accessory that pairs effortlessly with both ethnic kurtas and casual tees. Good attention to detail for the price bracket—no loud branding stamped across the front."),
        (3, "Looks sharp and well-constructed, though the strap/material feels firm during the first two weeks before softening up. Solid option if you want understated styling."),
        (5, "Finally an Indian accessory brand that skips garish logos! Lightweight, practical, and feels built for multi-year daily carry."),
        (2, "Nice minimal look, but water spots leave faint marks if you get caught in monsoon rain without wiping it promptly. Better for dry indoor/commute use."),
    ],
}

FAKE_REVIEW_TEMPLATES = [
    (5, "nice product good"),
    (5, "best product must buy 5 stars super"),
    (5, "very nice good quality awesome product"),
    (5, "superb nice product highly recommended buy now"),
    (5, "good quality best price nice"),
    (5, "osm product 5 star super quality"),
    (5, "amazing best item super fast nice"),
    (1, "worst fake bad product do not buy zero star"),
    (5, "100% original best super quality must buy"),
    (5, "nice item good seller best deal"),
]


def init_sqlite(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if db_path.exists():
        db_path.unlink()
    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA foreign_keys = ON;")

    schema_sql = (ROOT_DIR / "db" / "schema.sql").read_text(encoding="utf-8")
    sqlite_schema = (
        schema_sql.replace("INTEGER PRIMARY KEY AUTO_INCREMENT", "INTEGER PRIMARY KEY AUTOINCREMENT")
        .replace("TINYINT", "INTEGER")
        .replace("DOUBLE", "REAL")
    )
    conn.executescript(sqlite_schema)
    return conn


def init_mysql():
    import pymysql

    conn = pymysql.connect(
        host=os.getenv("MYSQL_HOST", "127.0.0.1"),
        port=int(os.getenv("MYSQL_PORT", "3306")),
        user=os.getenv("MYSQL_USER", "root"),
        password=os.getenv("MYSQL_PASSWORD", ""),
        database=os.getenv("MYSQL_DATABASE", "trustkart"),
        autocommit=False,
    )
    schema_sql = (ROOT_DIR / "db" / "schema.sql").read_text(encoding="utf-8")
    with conn.cursor() as cur:
        cur.execute("SET FOREIGN_KEY_CHECKS = 0;")
        for tbl in [
            "user_interactions",
            "bargain_locks",
            "bargain_sessions",
            "order_items",
            "orders",
            "reviews",
            "products",
            "users",
        ]:
            cur.execute(f"DROP TABLE IF EXISTS {tbl};")
        cur.execute("SET FOREIGN_KEY_CHECKS = 1;")
        for stmt in [s.strip() for s in schema_sql.split(";") if s.strip()]:
            if stmt.startswith("--") and "\n" not in stmt:
                continue
            cur.execute(stmt)
    conn.commit()
    return conn


def seed_database() -> None:
    load_env_file()
    random.seed(42)
    engine = os.getenv("DB_ENGINE", "sqlite").lower()

    if engine == "mysql":
        conn = init_mysql()
        ph = "%s"
    else:
        db_path = Path(os.getenv("SQLITE_PATH", str(DEFAULT_SQLITE_PATH)))
        if not db_path.is_absolute():
            db_path = ROOT_DIR / db_path
        conn = init_sqlite(db_path)
        ph = "?"

    now = datetime(2026, 12, 8, 10, 0, 0)
    cur = conn.cursor()

    # 1. Seed reviewer accounts
    genuine_user_ids: list[int] = []
    for idx, full_name in enumerate(GENUINE_USER_NAMES):
        email = f"buyer{idx + 1}@trustkart.demo"
        created_at = (now - timedelta(days=random.randint(90, 620))).strftime("%Y-%m-%d %H:%M:%S")
        cur.execute(
            f"INSERT INTO users (name, email, password_hash, role, created_at) VALUES ({ph}, {ph}, {ph}, {ph}, {ph})",
            (full_name, email, "!seeded-reviewer-disabled", "customer", created_at),
        )
        genuine_user_ids.append(cur.lastrowid)

    fake_user_ids: list[int] = []
    for idx, bot_name in enumerate(FAKE_FARM_USER_NAMES):
        email = f"burst{idx + 1}@tempbox.demo"
        created_at = (now - timedelta(days=random.randint(0, 4), hours=random.randint(1, 18))).strftime(
            "%Y-%m-%d %H:%M:%S"
        )
        cur.execute(
            f"INSERT INTO users (name, email, password_hash, role, created_at) VALUES ({ph}, {ph}, {ph}, {ph}, {ph})",
            (bot_name, email, "!seeded-reviewer-disabled", "customer", created_at),
        )
        fake_user_ids.append(cur.lastrowid)

    # 2. Seed 180 products (30 per category), each with its own unique product-matched visual
    product_image_map = generate_catalog_visuals(PRODUCTS_DATA)
    product_rows: list[tuple[int, str, str, int, str]] = []
    for _idx, (name, category, brand, desc, price, min_price, stock, profile) in enumerate(PRODUCTS_DATA):
        image_url = product_image_map[name]
        image_focus = "center"
        model_3d_url = MODEL_3D_URLS.get(name)
        created_at = (now - timedelta(days=random.randint(45, 240))).strftime("%Y-%m-%d %H:%M:%S")
        cur.execute(
            f"""
            INSERT INTO products
                (name, category, brand, description, price_inr, min_price_inr, stock, image_url, image_focus, model_3d_url, created_at)
            VALUES ({ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph})
            """,
            (name, category, brand, desc, price, min_price, stock, image_url, image_focus, model_3d_url, created_at),
        )
        product_rows.append((cur.lastrowid, category, profile, price, name))

    # 3. Seed 850+ reviews (authentic detailed feedback + engineered fake burst clusters)
    total_reviews = 0
    total_fake = 0

    for product_id, category, profile, _price, _name in product_rows:
        if profile == "clean":
            n_genuine, n_fake = random.randint(3, 5), random.choice([0, 0, 1])
        elif profile == "mixed":
            n_genuine, n_fake = random.randint(3, 4), random.randint(2, 3)
        else:
            n_genuine, n_fake = random.randint(2, 3), random.randint(5, 7)

        gen_pool = GENUINE_TEMPLATES_BY_CATEGORY[category]
        used_gen_users = random.sample(genuine_user_ids, k=min(n_genuine, len(genuine_user_ids)))
        base_days_ago = sorted(random.sample(range(4, 78), k=n_genuine), reverse=True)
        for i in range(n_genuine):
            rating, base_text = gen_pool[(product_id + i) % len(gen_pool)]
            extra_notes = [
                " Delivered cleanly to Dehradun.",
                " Good value compared to offline stores.",
                " Would happily recommend to batchmates.",
                " Honest specs match what arrived in the box.",
                "",
            ]
            text = base_text + extra_notes[(product_id + i) % len(extra_notes)]
            if (product_id + i) % 23 == 0:
                text = "Solid build quality, delivered quickly to Dehradun. Works well for daily use."
                rating = 5
            review_time = (
                now - timedelta(days=base_days_ago[i], hours=random.randint(1, 20), minutes=random.randint(0, 59))
            ).strftime("%Y-%m-%d %H:%M:%S")
            cur.execute(
                f"""
                INSERT INTO reviews
                    (product_id, user_id, rating, review_text, created_at, ground_truth_fake, is_flagged, fake_probability, flag_reasons)
                VALUES ({ph}, {ph}, {ph}, {ph}, {ph}, 0, 0, 0.0, '[]')
                """,
                (product_id, used_gen_users[i], rating, text, review_time),
            )
            total_reviews += 1

        if n_fake > 0:
            burst_anchor = now - timedelta(days=random.randint(1, 3), hours=random.randint(2, 10))
            burst_users = random.sample(fake_user_ids, k=min(n_fake, len(fake_user_ids)))
            for j in range(n_fake):
                rating, fake_text = FAKE_REVIEW_TEMPLATES[(product_id + j) % len(FAKE_REVIEW_TEMPLATES)]
                if (product_id + j) % 15 == 0:
                    fake_text = "Really nice product overall, packaging looked fine and quality feels very good for the price in India."
                    burst_time = (burst_anchor - timedelta(days=2, hours=j * 5)).strftime("%Y-%m-%d %H:%M:%S")
                    reviewer_id = genuine_user_ids[(product_id + j) % len(genuine_user_ids)]
                else:
                    burst_time = (burst_anchor + timedelta(minutes=j * random.randint(2, 8))).strftime(
                        "%Y-%m-%d %H:%M:%S"
                    )
                    reviewer_id = burst_users[j]
                cur.execute(
                    f"""
                    INSERT INTO reviews
                        (product_id, user_id, rating, review_text, created_at, ground_truth_fake, is_flagged, fake_probability, flag_reasons)
                    VALUES ({ph}, {ph}, {ph}, {ph}, {ph}, 1, 0, 0.0, '[]')
                    """,
                    (product_id, reviewer_id, rating, fake_text, burst_time),
                )
                total_reviews += 1
                total_fake += 1

    # 4. Seed 31 realistic historical orders across the past 30 days
    indian_addresses = [
        ("Aarav Sharma", "9876543210", "Prem Nagar, Near Uttaranchal University, Dehradun, Uttarakhand", "248007"),
        ("Diya Nair", "9845012345", "Indiranagar 100ft Road, Bengaluru, Karnataka", "560038"),
        ("Rohan Kulkarni", "9820112233", "Kothrud Paud Road, Pune, Maharashtra", "411038"),
        ("Ananya Verma", "9811223344", "Sector 62, Noida, Uttar Pradesh", "201309"),
        ("Kabir Mehta", "9898765432", "Navrangpura, Ahmedabad, Gujarat", "380009"),
        ("Ishita Bose", "9830098765", "Salt Lake Sector III, Kolkata, West Bengal", "700106"),
        ("Siddharth Rao", "9849054321", "Jubilee Hills Road 36, Hyderabad, Telangana", "500033"),
        ("Meera Iyer", "9840123456", "Adyar Gandhi Nagar, Chennai, Tamil Nadu", "600020"),
        ("Aditya Joshi", "9760123456", "Rajpur Road, Jakhan, Dehradun, Uttarakhand", "248001"),
        ("Priya Menon", "9895011223", "Panampilly Nagar, Kochi, Kerala", "682036"),
    ]

    popular_names = {
        "Prestige PKOSS 1.5L Stainless Electric Kettle",
        "boAt Nirvana Studio ANC Headphones",
        "Neeman's Cotton Classic Everyday Sneakers",
        "Wipro Garnet 9W Folding LED Study Lamp",
        "Cello Puro Matte Forest Insulated Bottle 1L",
        "Portronics Hydra 10 Wireless Mechanical Keyboard",
        "Homesake Brushed Antique Brass Table Lamp",
        "Titan Minimalist Antique Gold Dial Analog Watch",
    }
    popular_rows = [p for p in product_rows if p[4] in popular_names]

    total_orders_seeded = 0
    for day_offset in range(29, -1, -1):
        orders_today = 2 if (day_offset < 10 and day_offset % 3 == 0) else (0 if (day_offset > 18 and day_offset % 4 == 0) else 1)
        for slot in range(orders_today):
            addr_idx = (day_offset + slot) % len(indian_addresses)
            ship_name, phone, addr, pin = indian_addresses[addr_idx]
            user_id = genuine_user_ids[(day_offset * 3 + slot) % len(genuine_user_ids)]
            method = ["UPI", "COD", "CARD"][(day_offset + slot) % 3]
            pay_status = "COD_PENDING" if method == "COD" else "PAID"
            ord_status = "DELIVERED" if day_offset > 5 else ("SHIPPED" if day_offset > 2 else "CONFIRMED")

            basket_size = 1 if day_offset > 20 else (2 if day_offset > 8 else random.choice([2, 3]))
            chosen_products = [random.choice(popular_rows)]
            if basket_size > 1:
                extras = [p for p in random.sample(product_rows, k=basket_size) if p[0] != chosen_products[0][0]]
                chosen_products.extend(extras[: basket_size - 1])

            line_items = []
            total_inr = 0
            for prod_id, _cat, _prof, prod_price, _pname in chosen_products:
                qty = 2 if (day_offset < 12 and prod_price < 1300 and random.random() < 0.45) else 1
                total_inr += prod_price * qty
                line_items.append((prod_id, qty, prod_price))

            order_date = (now - timedelta(days=day_offset, hours=random.randint(1, 9), minutes=random.randint(0, 55))).strftime(
                "%Y-%m-%d %H:%M:%S"
            )
            cur.execute(
                f"""
                INSERT INTO orders
                    (user_id, payment_method, payment_status, order_status, total_inr, shipping_name, shipping_phone, shipping_address, shipping_pincode, created_at)
                VALUES ({ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph}, {ph})
                """,
                (user_id, method, pay_status, ord_status, total_inr, ship_name, phone, addr, pin, order_date),
            )
            order_id = cur.lastrowid
            for prod_id, qty, prod_price in line_items:
                cur.execute(
                    f"INSERT INTO order_items (order_id, product_id, quantity, unit_price_inr) VALUES ({ph}, {ph}, {ph}, {ph})",
                    (order_id, prod_id, qty, prod_price),
                )
            total_orders_seeded += 1

    # 5. Seed realistic co-view / co-purchase clusters for Item-Item Collaborative Filtering
    by_cat: dict[str, list[int]] = {}
    for prod_id, cat, _prof, _price, _pname in product_rows:
        by_cat.setdefault(cat, []).append(prod_id)

    interaction_clusters = [
        by_cat["hostel essentials"][:8] + by_cat["electronics"][:4],
        by_cat["electronics"][:8] + by_cat["accessories"][:5],
        by_cat["fashion"][:8] + by_cat["accessories"][:5],
        by_cat["home"][:8] + by_cat["gifts"][:5],
        by_cat["gifts"][:8] + by_cat["home"][:4],
        by_cat["fashion"][10:18] + by_cat["electronics"][10:15],
        by_cat["hostel essentials"][10:18] + by_cat["home"][10:15],
        by_cat["gifts"][10:18] + by_cat["accessories"][10:16],
    ]

    interaction_count = 0
    for idx, user_id in enumerate(genuine_user_ids):
        cluster = interaction_clusters[idx % len(interaction_clusters)]
        picked = random.sample(cluster, k=min(5, len(cluster)))
        for j, pid in enumerate(picked):
            itype = "purchase" if j < 2 else "view"
            ts = (now - timedelta(days=random.randint(1, 35), hours=j * 2)).strftime("%Y-%m-%d %H:%M:%S")
            cur.execute(
                f"INSERT INTO user_interactions (user_id, product_id, interaction_type, created_at) VALUES ({ph}, {ph}, {ph}, {ph})",
                (user_id, pid, itype, ts),
            )
            interaction_count += 1

    conn.commit()
    conn.close()
    counts = {cat: len(ids) for cat, ids in by_cat.items()}
    print(
        f"[TrustKart Seed] Done ({engine}). Inserted {len(PRODUCTS_DATA)} products {counts} "
        f"({len(MODEL_3D_URLS)} with 3D/AR models), {len(genuine_user_ids) + len(fake_user_ids)} users, "
        f"{total_reviews} reviews ({total_fake} synthetic fake, {total_reviews - total_fake} genuine), "
        f"{total_orders_seeded} orders across 30 days, and {interaction_count} recommender interactions."
    )


if __name__ == "__main__":
    seed_database()
