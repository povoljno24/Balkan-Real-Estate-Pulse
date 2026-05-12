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

function cleanData(rawPrice, sizeText) {
    let price = 0;
    if (rawPrice && rawPrice !== 'Dogovor') {
        let cleanedPrice = rawPrice.replace(/[^0-9.,]/g, '');
        cleanedPrice = cleanedPrice.replace(/\./g, '');
        price = parseFloat(cleanedPrice);
    }

    let size_m2 = 0;
    if (sizeText) {
        let cleanedSize = sizeText.split('m')[0].trim().replace(',', '.');
        size_m2 = parseFloat(cleanedSize);
    }

    return { price, size_m2 };
}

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

async function scrapeHaloOglasi() {
    console.log("🚀 Starting HaloOglasi Scraper Engine...");
    
    const browser = await puppeteer.launch({
        headless: 'new', 
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36');

    const targetUrl = 'https://www.halooglasi.com/nekretnine/prodaja-stanova/beograd';
    console.log(`🌐 Navigating to ${targetUrl}`);

    try {
        await page.goto(targetUrl, { waitUntil: 'networkidle2', timeout: 60000 });
        await page.waitForSelector('.product-item', { timeout: 10000 });
        console.log("✅ Page loaded successfully. Extracting and cleaning data...");

        const rawListings = await page.evaluate(() => {
            const results = [];
            const adCards = document.querySelectorAll('.product-item');
            
            adCards.forEach(card => {
                const titleElement = card.querySelector('.product-title a');
                const title = titleElement ? titleElement.innerText.trim() : 'No title';
                
                const urlPath = titleElement ? titleElement.getAttribute('href') : '';
                const fullUrl = urlPath ? `https://www.halooglasi.com${urlPath}` : '';
                
                let external_id = '';
                if (urlPath) {
                    const match = urlPath.match(/\/(\d+)(\?|$)/);
                    if (match) external_id = `halo-${match[1]}`;
                }

                const priceElement = card.querySelector('.central-feature span');
                const rawPrice = priceElement ? priceElement.getAttribute('data-value') || priceElement.innerText.trim() : '0';
                
                let sizeText = '';
                const features = card.querySelectorAll('.product-features li');
                features.forEach(f => {
                    const text = f.innerText.trim();
                    if (text.includes('m') && text.includes('2')) {
                        sizeText = text;
                    }
                });

                const cardText = card.innerText || '';

                if (title !== 'No title' && external_id) {
                     results.push({ title, rawPrice, sizeText, url: fullUrl, external_id, cardText });
                }
            });
            return results;
        });

        // Process and clean the raw data
        const cleanListings = rawListings.map(item => {
            const { price, size_m2 } = cleanData(item.rawPrice, item.sizeText);
            const neighborhood = deduceNeighborhood(`${item.title} ${item.cardText}`);
            
            return {
                external_id: item.external_id,
                source: 'halo_oglasi',
                title: item.title,
                price: price,
                size_m2: size_m2,
                city: 'Beograd',
                neighborhood: neighborhood,
                listing_type: 'sale',
                property_type: 'apartment',
                url: item.url
            };
        }).filter(item => item.price > 0 && item.size_m2 > 0); 

        console.log(`🎉 Successfully cleaned ${cleanListings.length} listings. Pushing to Database...`);

        // Insert into Supabase
        // We use upsert so if we run the scraper twice, it updates existing listings instead of crashing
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

scrapeHaloOglasi();
