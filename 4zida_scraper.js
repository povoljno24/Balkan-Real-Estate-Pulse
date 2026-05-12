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
    if (rawPrice) {
        // "157.000 €" -> 157000
        let cleanedPrice = rawPrice.replace(/[^0-9]/g, '');
        price = parseFloat(cleanedPrice);
    }

    let size_m2 = 0;
    if (sizeText) {
        // "30m² | 1 soba" -> 30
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

async function scrape4Zida() {
    console.log("🚀 Starting 4zida Scraper Engine...");
    
    const browser = await puppeteer.launch({
        headless: 'new', 
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36');

    const targetUrl = 'https://www.4zida.rs/prodaja-stanova/beograd';
    console.log(`🌐 Navigating to ${targetUrl}`);

    try {
        await page.goto(targetUrl, { waitUntil: 'networkidle2', timeout: 60000 });
        await page.waitForSelector('div[test-data="ad-search-card"]', { timeout: 10000 });
        console.log("✅ Page loaded successfully. Extracting and cleaning data...");

        const rawListings = await page.evaluate(() => {
            const results = [];
            const adCards = document.querySelectorAll('div[test-data="ad-search-card"]');
            
            adCards.forEach(card => {
                const titleElement = card.querySelector('p.truncate.font-medium');
                const title = titleElement ? titleElement.innerText.trim() : 'No title';
                
                const linkElement = card.querySelector('a.flex.justify-between.gap-1');
                const urlPath = linkElement ? linkElement.getAttribute('href') : '';
                const fullUrl = urlPath ? `https://www.4zida.rs${urlPath}` : '';
                
                // Extract external_id from URL (e.g., /prodaja-stanova/.../691b648c1c6add4aa806ead7)
                let external_id = '';
                if (urlPath) {
                    const parts = urlPath.split('/');
                    const idPart = parts[parts.length - 1];
                    if (idPart) external_id = `4zida-${idPart}`;
                }

                // Find price
                const priceElement = card.querySelector('span.inline-flex.items-center.justify-end.gap-1');
                const rawPrice = priceElement ? priceElement.innerText.trim() : '0';
                
                // Find size (Usually an 'a' tag with class 'px-3 text-sm' that contains 'm²')
                let sizeText = '';
                const detailLinks = card.querySelectorAll('a.px-3.text-sm');
                detailLinks.forEach(a => {
                    const text = a.innerText.trim();
                    if (text.includes('m²') || text.includes('m2')) {
                        sizeText = text;
                    }
                });

                const cardText = card.innerText || '';

                if (title !== 'No title' && external_id && !external_id.includes('undefined')) {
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
                source: '4zida',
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

        console.log(`🎉 Successfully cleaned ${cleanListings.length} listings from 4zida. Pushing to Database...`);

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

scrape4Zida();
