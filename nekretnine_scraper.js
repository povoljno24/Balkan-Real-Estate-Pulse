const puppeteer = require('puppeteer');
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

// Initialize Supabase Client
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
    console.error("❌ ERROR: Supabase URL and Key are missing in .env file!");
    process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

function deduceNeighborhood(text) {
    if (!text) return 'General';
    const list = [
        'Vračar', 'Novi Beograd', 'Dorćol', 'Zvezdara', 'Palilula', 
        'Voždovac', 'Savski venac', 'Stari grad', 'Zemun', 'Čukarica', 
        'Rakovica', 'Banovo brdo', 'Mirijevo', 'Karaburma', 'Senjak', 
        'Dedinje', 'Bežanijska kosa', 'Braće Jerković', 'Medaković', 
        'Konjarnik', 'Vidikovac', 'Žarkovo', 'Krnjača', 'Borča'
    ];
    for (const n of list) {
        if (text.toLowerCase().includes(n.toLowerCase())) {
            return n;
        }
    }
    return 'General';
}

async function scrapeNekretnine() {
    console.log("🚀 Starting Nekretnine.rs Scraper Engine...");
    
    const browser = await puppeteer.launch({
        headless: 'new', 
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36');

    const targetUrl = 'https://www.nekretnine.rs/stambeni-objekti/stanovi/izdavanje-prodaja/prodaja/grad/beograd/lista/po-stranici/10/';
    console.log(`🌐 Navigating to ${targetUrl}`);

    try {
        await page.goto(targetUrl, { waitUntil: 'networkidle2', timeout: 60000 });
        console.log("✅ Page loaded successfully. Extracting data directly from dataLayer...");

        // Nekretnine exposes their items directly in a window variable `analyticsItemList`
        const rawListings = await page.evaluate(() => {
            if (typeof analyticsItemList !== 'undefined') {
                return analyticsItemList;
            }
            return [];
        });

        // Process and clean the raw data
        const cleanListings = rawListings.map(item => {
            const neighborhood = deduceNeighborhood(`${item.item_name} ${item.item_category3 || ''} ${item.item_category2 || ''}`);
            return {
                external_id: `nekretnine-${item.item_id}`,
                source: 'nekretnine.rs',
                title: item.item_name,
                price: parseFloat(item.price),
                size_m2: parseFloat(item.item_category4), // size in m2 is stored in category4
                city: 'Beograd',
                neighborhood: neighborhood,
                listing_type: 'sale',
                property_type: 'apartment',
                // Since URL isn't in the dataLayer, we will build a generic one or leave it blank
                // Actually they do ID based routing, e.g., https://www.nekretnine.rs/nekretnine/...
                url: `https://www.nekretnine.rs/stambeni-objekti/stanovi/${item.item_id}/oglas.htm` 
            };
        }).filter(item => !isNaN(item.price) && !isNaN(item.size_m2) && item.price > 0 && item.size_m2 > 0); 

        console.log(`🎉 Successfully cleaned ${cleanListings.length} listings from Nekretnine.rs. Pushing to Database...`);

        // Insert into Supabase
        const { data, error } = await supabase
            .from('raw_listings')
            .upsert(cleanListings, { onConflict: 'external_id' })
            .select();

        if (error) {
            console.error("❌ Database Error:", error.message);
        } else {
            console.log(`✅ Success! Inserted/Updated ${data ? data.length : 0} listings in Supabase.`);
        }

    } catch (error) {
        console.error("❌ Error during scraping:", error.message);
    } finally {
        await browser.close();
        console.log("🛑 Browser closed.");
    }
}

scrapeNekretnine();
