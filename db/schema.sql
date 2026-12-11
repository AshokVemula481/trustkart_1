-- ============================================================================
-- TrustKart Relational Database Schema (MySQL 8+ / SQLite compatible design)
-- B.Tech 4th-Year Minor Project (Uttaranchal University, CSP-01)
-- ============================================================================
-- Note: For MySQL, run: CREATE DATABASE IF NOT EXISTS trustkart; USE trustkart;
-- Foreign keys enforce referential integrity across users, products, reviews,
-- orders, and order_items.
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(190) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'customer', -- 'customer' | 'admin'
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(180) NOT NULL,
    category VARCHAR(60) NOT NULL, -- electronics, fashion, home, hostel essentials, gifts, accessories
    brand VARCHAR(100) NOT NULL,
    description TEXT NOT NULL,
    price_inr INTEGER NOT NULL,
    min_price_inr INTEGER NOT NULL, -- SECRET seller floor; NEVER exposed to customer endpoints
    stock INTEGER NOT NULL DEFAULT 0,
    image_url VARCHAR(500) NOT NULL,
    image_focus VARCHAR(40) NOT NULL DEFAULT 'center',
    model_3d_url VARCHAR(500) NULL,
    trust_score INTEGER NOT NULL DEFAULT 80,
    genuine_review_count INTEGER NOT NULL DEFAULT 0,
    flagged_review_count INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTO_INCREMENT,
    product_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    rating INTEGER NOT NULL, -- 1 to 5
    review_text TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- ML Fake-Review Detector outputs & evaluation ground truth
    ground_truth_fake TINYINT NOT NULL DEFAULT 0, -- 1 = synthetic fake seed (used only in ml/evaluate.py)
    is_flagged TINYINT NOT NULL DEFAULT 0,
    fake_probability DOUBLE NOT NULL DEFAULT 0.0,
    flag_reasons TEXT NOT NULL DEFAULT '[]', -- JSON array of human-readable explanations
    CONSTRAINT fk_reviews_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_reviews_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTO_INCREMENT,
    user_id INTEGER NOT NULL,
    payment_method VARCHAR(20) NOT NULL, -- 'UPI' | 'CARD' | 'COD'
    payment_status VARCHAR(30) NOT NULL DEFAULT 'PAID', -- 'PAID' | 'COD_PENDING'
    order_status VARCHAR(30) NOT NULL DEFAULT 'CONFIRMED', -- 'CONFIRMED' | 'SHIPPED' | 'DELIVERED'
    total_inr INTEGER NOT NULL,
    shipping_name VARCHAR(120) NOT NULL,
    shipping_phone VARCHAR(20) NOT NULL,
    shipping_address TEXT NOT NULL,
    shipping_pincode VARCHAR(10) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTO_INCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price_inr INTEGER NOT NULL,
    CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bargain_sessions (
    id INTEGER PRIMARY KEY AUTO_INCREMENT,
    session_token VARCHAR(64) NOT NULL UNIQUE,
    product_id INTEGER NOT NULL,
    user_id INTEGER NULL,
    round_count INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN', -- 'OPEN' | 'ACCEPTED' | 'EXHAUSTED'
    last_offer_inr INTEGER NULL,
    last_counter_inr INTEGER NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_bargain_sessions_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_bargain_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS bargain_locks (
    id INTEGER PRIMARY KEY AUTO_INCREMENT,
    lock_code VARCHAR(64) NOT NULL UNIQUE,
    product_id INTEGER NOT NULL,
    user_id INTEGER NULL,
    locked_price_inr INTEGER NOT NULL,
    expires_at DATETIME NOT NULL,
    redeemed TINYINT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_bargain_locks_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_bargain_locks_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS user_interactions (
    id INTEGER PRIMARY KEY AUTO_INCREMENT,
    user_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    interaction_type VARCHAR(20) NOT NULL DEFAULT 'view', -- 'view' | 'purchase'
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_interactions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_interactions_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE INDEX idx_products_category ON products(category);
CREATE INDEX idx_products_price ON products(price_inr);
CREATE INDEX idx_reviews_product ON reviews(product_id);
CREATE INDEX idx_orders_user ON orders(user_id);
CREATE INDEX idx_interactions_product ON user_interactions(product_id);
CREATE INDEX idx_interactions_user ON user_interactions(user_id);
CREATE INDEX idx_bargain_locks_code ON bargain_locks(lock_code);
