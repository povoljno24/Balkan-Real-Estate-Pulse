-- Balkan Real Estate Pulse API Database Schema
-- Run this in your Supabase SQL Editor

-- ==========================================
-- MIGRATION SCRIPT FOR EXISTING DATABASE
-- (Run this snippet if you already created the tables previously)
-- ==========================================
/*
ALTER TABLE raw_listings 
ADD COLUMN IF NOT EXISTS listing_type TEXT DEFAULT 'sale',
ADD COLUMN IF NOT EXISTS property_type TEXT DEFAULT 'apartment';

CREATE INDEX IF NOT EXISTS idx_raw_listings_type ON raw_listings(listing_type, property_type);
*/
-- ==========================================

-- Table for Raw Listings
CREATE TABLE IF NOT EXISTS raw_listings (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    external_id TEXT UNIQUE NOT NULL, -- To prevent duplicates (e.g. halo-12345)
    source TEXT NOT NULL, -- e.g. 'halo_oglasi', '4zida'
    title TEXT,
    price DECIMAL NOT NULL,
    size_m2 DECIMAL NOT NULL,
    price_per_m2 DECIMAL GENERATED ALWAYS AS (price / size_m2) STORED,
    city TEXT NOT NULL,
    neighborhood TEXT,
    listing_type TEXT DEFAULT 'sale', -- e.g. 'sale', 'rent'
    property_type TEXT DEFAULT 'apartment', -- e.g. 'apartment', 'house'
    url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table for Daily Neighborhood Statistics
CREATE TABLE IF NOT EXISTS neighborhood_stats (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    city TEXT NOT NULL,
    neighborhood TEXT NOT NULL,
    avg_price_per_m2 DECIMAL NOT NULL,
    listing_count INTEGER NOT NULL,
    snapshot_date DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(city, neighborhood, snapshot_date)
);

-- Create some useful indexes for the API queries
CREATE INDEX IF NOT EXISTS idx_raw_listings_city ON raw_listings(city);
CREATE INDEX IF NOT EXISTS idx_raw_listings_neighborhood ON raw_listings(neighborhood);
CREATE INDEX IF NOT EXISTS idx_raw_listings_type ON raw_listings(listing_type, property_type);
CREATE INDEX IF NOT EXISTS idx_stats_city_neighborhood_date ON neighborhood_stats(city, neighborhood, snapshot_date);

-- Optional RLS policies if you want to secure it later, for now we can leave it default or public read
-- ALTER TABLE raw_listings ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY "Public can view raw listings" ON raw_listings FOR SELECT USING (true);
